import json
from datetime import timedelta
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDay, TruncMonth, TruncWeek, TruncYear
from django.http import FileResponse, Http404, HttpResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from rest_framework import mixins, status, viewsets
from rest_framework.authentication import SessionAuthentication, TokenAuthentication
from rest_framework.authtoken.models import Token
from rest_framework.decorators import action
from rest_framework.exceptions import APIException, NotFound, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from .exports import build_excel_report, build_pdf_report
from .filters import filter_deposits, parse_date_param
from .models import AuditLog, Deposit, User
from .pagination import StandardResultsPagination
from .serializers import (
    AuditLogSerializer,
    ChangePasswordSerializer,
    DepositCreateSerializer,
    DepositSerializer,
    DepositUpdateSerializer,
    DisputeSerializer,
    DuplicateSerializer,
    LoginSerializer,
    MemberSerializer,
    UserSerializer,
)
from .services import find_possible_duplicates, record_audit


class DuplicateDepositError(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "possible_duplicate"
    default_detail = "A deposit with the same amount and date already exists."


def money(value) -> str:
    """Serialize a decimal money value consistently with two decimals."""
    return str(Decimal(value or 0).quantize(Decimal("0.01")))


# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------
class CsrfView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @method_decorator(ensure_csrf_cookie)
    def get(self, request):
        return Response({"detail": "CSRF cookie set."})


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    @method_decorator(csrf_protect)
    def post(self, request):
        return self._login(request)

    def _login(self, request, issue_token=False):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data["username"].strip(),
            password=serializer.validated_data["password"],
        )
        if user is None:
            return Response(
                {"detail": "Invalid username or password."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user.is_active:
            return Response({"detail": "This account is disabled."}, status=status.HTTP_403_FORBIDDEN)
        login(request, user)
        data = UserSerializer(user).data
        if issue_token:
            token, _ = Token.objects.get_or_create(user=user)
            data["token"] = token.key
        return Response(data)


class TokenLoginView(LoginView):
    """Cross-origin login for the Android APK: no CSRF, returns a Bearer token."""

    def post(self, request):
        return self._login(request, issue_token=True)


class LogoutView(APIView):
    def post(self, request):
        if isinstance(request.auth, Token):
            request.auth.delete()
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    def get(self, request):
        return Response(UserSerializer(request.user).data)


class ChangePasswordView(APIView):
    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(serializer.validated_data["current_password"]):
            raise ValidationError({"current_password": "Current password is not correct."})
        new_password = serializer.validated_data["new_password"]
        try:
            validate_password(new_password, user)
        except DjangoValidationError as exc:
            raise ValidationError({"new_password": list(exc.messages)})
        user.set_password(new_password)
        user.save(update_fields=["password"])
        update_session_auth_hash(request, user)
        return Response({"detail": "Password updated."})


class MembersView(APIView):
    def get(self, request):
        members = User.objects.filter(family_id=request.user.family_id).order_by("role", "username")
        return Response(MemberSerializer(members, many=True).data)


# ---------------------------------------------------------------------------
# Deposits
# ---------------------------------------------------------------------------
class DepositViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Deposits are never hard-deleted through the API."""

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Deposit.objects.none()
        user = self.request.user
        if not user.is_authenticated or user.family_id is None:
            return Deposit.objects.none()
        return Deposit.objects.filter(family_id=user.family_id).select_related(
            "recorded_by", "confirmed_by", "duplicate_of"
        )

    def get_serializer_class(self):
        if self.action == "create":
            return DepositCreateSerializer
        if self.action in {"update", "partial_update"}:
            return DepositUpdateSerializer
        return DepositSerializer

    def get_serializer_context(self):
        return {**super().get_serializer_context(), "request": self.request}

    def list(self, request, *args, **kwargs):
        queryset = filter_deposits(self.get_queryset(), request.query_params)
        page = StandardResultsPagination()
        page_items = page.paginate_queryset(queryset, request, view=self)
        serializer = DepositSerializer(page_items, many=True, context=self.get_serializer_context())
        return page.get_paginated_response(serializer.data)

    def create(self, request, *args, **kwargs):
        if request.user.family_id is None:
            raise ValidationError({"detail": "Your account is not linked to a family yet."})
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        acknowledge = data.pop("acknowledge_duplicate", False)

        if not acknowledge:
            duplicates = find_possible_duplicates(
                request.user.family, data["amount"], data["date"]
            )
            if duplicates:
                raise DuplicateDepositError(
                    detail={
                        "message": "A deposit with the same amount and date already exists. "
                        "Review it before adding another.",
                        "duplicates": DepositSerializer(
                            duplicates, many=True, context=self.get_serializer_context()
                        ).data,
                    }
                )

        with transaction.atomic():
            deposit = Deposit.objects.create(
                family=request.user.family,
                recorded_by=request.user,
                **data,
            )
            record_audit(
                deposit,
                request.user,
                AuditLog.Action.CREATED,
                {"amount": str(deposit.amount), "date": deposit.date.isoformat()},
            )
        out = DepositSerializer(deposit, context=self.get_serializer_context())
        return Response(out.data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        with transaction.atomic():
            instance = Deposit.objects.select_for_update().get(pk=self.get_object().pk)
            if instance.recorded_by_id != request.user.id:
                raise PermissionDenied("Only the person who recorded this deposit can edit it.")
            if instance.status == Deposit.Status.CONFIRMED:
                raise PermissionDenied("Confirmed deposits cannot be edited. Dispute it first.")
            if instance.duplicate_of_id is not None:
                raise PermissionDenied("This entry is flagged as a duplicate. Remove the duplicate link first.")

            serializer = DepositUpdateSerializer(instance, data=request.data, partial=partial)
            serializer.is_valid(raise_exception=True)

            changes = {}
            for field, new_value in serializer.validated_data.items():
                old_value = getattr(instance, field)
                if old_value != new_value:
                    changes[field] = {
                        "old": old_value.isoformat() if hasattr(old_value, "isoformat") else str(old_value),
                        "new": new_value.isoformat() if hasattr(new_value, "isoformat") else str(new_value),
                    }

            if instance.status == Deposit.Status.DISPUTED:
                changes["status"] = {"old": "disputed", "new": "pending"}
                changes["dispute_reason"] = {"old": instance.dispute_reason, "new": ""}
                instance.status = Deposit.Status.PENDING
                instance.dispute_reason = ""

            serializer.save()
            if changes:
                record_audit(instance, request.user, AuditLog.Action.UPDATED, changes)

        out = DepositSerializer(instance, context=self.get_serializer_context())
        return Response(out.data)

    def _get_locked_deposit(self, pk) -> Deposit:
        deposit = Deposit.objects.select_for_update().filter(pk=pk, family_id=self.request.user.family_id)
        deposit = deposit.select_related("recorded_by", "confirmed_by").first()
        if deposit is None:
            raise NotFound("Deposit not found.")
        return deposit

    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        with transaction.atomic():
            deposit = self._get_locked_deposit(pk)
            if deposit.recorded_by_id == request.user.id:
                raise PermissionDenied("You cannot confirm a deposit you recorded yourself.")
            if deposit.status == Deposit.Status.CONFIRMED:
                raise ValidationError({"detail": "This deposit is already confirmed."})
            if deposit.duplicate_of_id is not None:
                raise ValidationError({"detail": "Remove the duplicate link before confirming."})

            previous_status = deposit.status
            deposit.status = Deposit.Status.CONFIRMED
            deposit.confirmed_by = request.user
            deposit.confirmed_at = timezone.now()
            deposit.dispute_reason = ""
            deposit.save(update_fields=["status", "confirmed_by", "confirmed_at", "dispute_reason", "updated_at"])
            record_audit(
                deposit,
                request.user,
                AuditLog.Action.CONFIRMED,
                {"status": {"old": previous_status, "new": "confirmed"}},
            )
        return Response(DepositSerializer(deposit, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["post"])
    def dispute(self, request, pk=None):
        serializer = DisputeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data["reason"]

        with transaction.atomic():
            deposit = self._get_locked_deposit(pk)
            if deposit.recorded_by_id == request.user.id:
                raise PermissionDenied("You cannot dispute a deposit you recorded yourself.")
            if deposit.status == Deposit.Status.DISPUTED:
                raise ValidationError({"detail": "This deposit is already disputed."})

            previous = {
                "status": deposit.status,
                "confirmed_by": deposit.confirmed_by.display_name if deposit.confirmed_by else None,
            }
            deposit.status = Deposit.Status.DISPUTED
            deposit.dispute_reason = reason
            deposit.confirmed_by = None
            deposit.confirmed_at = None
            deposit.save(update_fields=["status", "dispute_reason", "confirmed_by", "confirmed_at", "updated_at"])
            record_audit(
                deposit,
                request.user,
                AuditLog.Action.DISPUTED,
                {**previous, "reason": reason, "status_new": "disputed"},
            )
        return Response(DepositSerializer(deposit, context=self.get_serializer_context()).data)

    @action(detail=True, methods=["post"])
    def duplicate(self, request, pk=None):
        serializer = DuplicateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_id = serializer.validated_data["duplicate_of"]

        with transaction.atomic():
            deposit = self._get_locked_deposit(pk)

            if target_id is None:
                if deposit.duplicate_of_id is None:
                    raise ValidationError({"detail": "This deposit is not linked to a duplicate."})
                previous = {"duplicate_of": str(deposit.duplicate_of_id), "status": deposit.status}
                deposit.duplicate_of = None
                deposit.dispute_reason = ""
                deposit.status = Deposit.Status.PENDING
                deposit.save(update_fields=["duplicate_of", "dispute_reason", "status", "updated_at"])
                record_audit(deposit, request.user, AuditLog.Action.DUPLICATE_RESOLVED, previous)
            else:
                if target_id == deposit.id:
                    raise ValidationError({"duplicate_of": "A deposit cannot be a duplicate of itself."})
                target = Deposit.objects.filter(pk=target_id, family_id=request.user.family_id).first()
                if target is None:
                    raise ValidationError({"duplicate_of": "The selected deposit was not found."})
                if deposit.status == Deposit.Status.CONFIRMED:
                    raise ValidationError({"detail": "Dispute this deposit before flagging it as a duplicate."})

                previous = {"duplicate_of": str(deposit.duplicate_of_id) if deposit.duplicate_of_id else None}
                deposit.duplicate_of = target
                deposit.status = Deposit.Status.DISPUTED
                deposit.dispute_reason = (
                    f"Marked as duplicate of {str(target.id)[:8]} "
                    f"({target.date.isoformat()}, {target.amount} ETB)."
                )
                deposit.confirmed_by = None
                deposit.confirmed_at = None
                deposit.save(
                    update_fields=[
                        "duplicate_of",
                        "status",
                        "dispute_reason",
                        "confirmed_by",
                        "confirmed_at",
                        "updated_at",
                    ]
                )
                record_audit(
                    deposit,
                    request.user,
                    AuditLog.Action.DUPLICATE_FLAGGED,
                    {**previous, "duplicate_of_new": str(target_id)},
                )

        return Response(DepositSerializer(deposit, context=self.get_serializer_context()).data)

    @action(detail=False, methods=["get"])
    def duplicates(self, request):
        raw_amount = request.query_params.get("amount")
        raw_date = request.query_params.get("date")
        if not raw_amount or not raw_date:
            raise ValidationError({"detail": "amount and date are required."})
        try:
            amount = Decimal(raw_amount)
        except (InvalidOperation, TypeError):
            raise ValidationError({"amount": "Enter a valid amount."})
        deposit_date = parse_date_param(request.query_params, "date")
        exclude = request.query_params.get("exclude")

        matches = find_possible_duplicates(
            request.user.family, amount, deposit_date, exclude_id=exclude, day_tolerance=1
        )
        return Response(
            {
                "count": len(matches),
                "results": DepositSerializer(
                    matches, many=True, context=self.get_serializer_context()
                ).data,
            }
        )


# ---------------------------------------------------------------------------
# Dashboard and reports
# ---------------------------------------------------------------------------
def _family_deposits(user):
    if user.family_id is None:
        return Deposit.objects.none()
    return Deposit.objects.filter(family_id=user.family_id)


class DashboardView(APIView):
    def get(self, request):
        qs = _family_deposits(request.user)
        today = timezone.localdate()
        month_start = today.replace(day=1)

        all_time = qs.aggregate(
            total=Sum("amount"),
            confirmed=Sum("amount", filter=Q(status="confirmed")),
            pending=Sum("amount", filter=Q(status="pending")),
            disputed=Sum("amount", filter=Q(status="disputed")),
            count=Count("id"),
            count_pending=Count("id", filter=Q(status="pending")),
            count_confirmed=Count("id", filter=Q(status="confirmed")),
            count_disputed=Count("id", filter=Q(status="disputed")),
        )
        month = qs.filter(date__gte=month_start, date__lte=today).aggregate(
            deposited=Sum("amount"),
            confirmed=Sum("amount", filter=Q(status="confirmed")),
            pending=Sum("amount", filter=Q(status="pending")),
            count=Count("id"),
        )

        start_month = month_start
        for _ in range(11):
            start_month = (start_month - timedelta(days=1)).replace(day=1)

        rows = (
            qs.filter(date__gte=start_month)
            .annotate(bucket=TruncMonth("date"))
            .values("bucket")
            .annotate(
                deposited=Sum("amount"),
                confirmed=Sum("amount", filter=Q(status="confirmed")),
                count=Count("id"),
            )
            .order_by("bucket")
        )
        by_month = {row["bucket"].date().replace(day=1) if hasattr(row["bucket"], "date") else row["bucket"]: row for row in rows}

        chart = []
        cursor = start_month
        for _ in range(12):
            row = by_month.get(cursor)
            chart.append(
                {
                    "month": cursor.strftime("%Y-%m"),
                    "label": cursor.strftime("%b"),
                    "deposited": money(row["deposited"]) if row else "0.00",
                    "confirmed": money(row["confirmed"]) if row else "0.00",
                    "count": row["count"] if row else 0,
                }
            )
            cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)

        context = {"request": request}
        recent = qs.select_related("recorded_by", "confirmed_by")[:6]
        pending = qs.filter(status="pending").select_related("recorded_by", "confirmed_by")[:8]

        return Response(
            {
                "today": today,
                "month": month_start.strftime("%Y-%m"),
                "totals": {
                    "month_deposited": money(month["deposited"]),
                    "month_confirmed": money(month["confirmed"]),
                    "month_pending": money(month["pending"]),
                    "month_count": month["count"] or 0,
                    "total_confirmed": money(all_time["confirmed"]),
                    "total_pending": money(all_time["pending"]),
                    "total_disputed": money(all_time["disputed"]),
                    "total_recorded": money(all_time["total"]),
                    "count": all_time["count"] or 0,
                    "count_pending": all_time["count_pending"] or 0,
                    "count_confirmed": all_time["count_confirmed"] or 0,
                    "count_disputed": all_time["count_disputed"] or 0,
                },
                "recent": DepositSerializer(recent, many=True, context=context).data,
                "pending_queue": DepositSerializer(pending, many=True, context=context).data,
                "monthly_chart": chart,
            }
        )


PERIOD_TRUNCS = {
    "daily": TruncDay,
    "weekly": TruncWeek,
    "monthly": TruncMonth,
    "yearly": TruncYear,
}


def _period_label(period: str, value) -> str:
    day = value.date() if hasattr(value, "date") else value
    if period == "daily":
        return day.strftime("%d %b %Y")
    if period == "weekly":
        return f"Week of {day.strftime('%d %b %Y')}"
    if period == "monthly":
        return day.strftime("%B %Y")
    return day.strftime("%Y")


class SummaryView(APIView):
    def get(self, request):
        period = request.query_params.get("period", "monthly")
        if period not in PERIOD_TRUNCS:
            raise ValidationError({"period": "Use daily, weekly, monthly or yearly."})

        qs = filter_deposits(_family_deposits(request.user), request.query_params)
        rows = (
            qs.annotate(bucket=PERIOD_TRUNCS[period]("date"))
            .values("bucket")
            .annotate(
                deposited=Sum("amount"),
                confirmed=Sum("amount", filter=Q(status="confirmed")),
                pending=Sum("amount", filter=Q(status="pending")),
                disputed=Sum("amount", filter=Q(status="disputed")),
                count=Count("id"),
            )
            .order_by("bucket")
        )
        totals = qs.aggregate(
            deposited=Sum("amount"),
            confirmed=Sum("amount", filter=Q(status="confirmed")),
            pending=Sum("amount", filter=Q(status="pending")),
            count=Count("id"),
        )
        return Response(
            {
                "period": period,
                "rows": [
                    {
                        "period_start": (row["bucket"].date() if hasattr(row["bucket"], "date") else row["bucket"]).isoformat(),
                        "label": _period_label(period, row["bucket"]),
                        "deposited": money(row["deposited"]),
                        "confirmed": money(row["confirmed"]),
                        "pending": money(row["pending"]),
                        "disputed": money(row["disputed"]),
                        "count": row["count"],
                    }
                    for row in rows
                ],
                "totals": {
                    "deposited": money(totals["deposited"]),
                    "confirmed": money(totals["confirmed"]),
                    "pending": money(totals["pending"]),
                    "count": totals["count"] or 0,
                },
            }
        )


class QueryTokenAuthentication(TokenAuthentication):
    """Lets export downloads opened directly by the browser pass ?api_token=."""

    def authenticate(self, request):
        token = request.query_params.get("api_token")
        if not token:
            return None
        return self.authenticate_credentials(token)


class ExportView(APIView):
    file_format = None
    authentication_classes = [TokenAuthentication, QueryTokenAuthentication, SessionAuthentication]

    def get(self, request):
        qs = filter_deposits(_family_deposits(request.user), request.query_params).order_by("date", "created_at")
        deposits = list(qs.select_related("recorded_by", "confirmed_by"))
        filters = {key: request.query_params.get(key) for key in ("date_from", "date_to", "status", "q")}
        stamp = timezone.localdate().isoformat()

        if self.file_format == "pdf":
            content = build_pdf_report(deposits, request.user.family, request.user, filters)
            response = HttpResponse(content, content_type="application/pdf")
            response["Content-Disposition"] = f'attachment; filename="family-ledger-{stamp}.pdf"'
        else:
            content = build_excel_report(deposits, request.user.family, request.user, filters)
            response = HttpResponse(
                content,
                content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            response["Content-Disposition"] = f'attachment; filename="family-ledger-{stamp}.xlsx"'
        return response


class ExportPdfView(ExportView):
    file_format = "pdf"


class ExportExcelView(ExportView):
    file_format = "excel"


class AuditListView(APIView):
    def get(self, request):
        qs = AuditLog.objects.filter(deposit__family_id=request.user.family_id).select_related(
            "actor", "deposit"
        )
        deposit_id = request.query_params.get("deposit")
        if deposit_id:
            qs = qs.filter(deposit_id=deposit_id)
        from .pagination import StandardResultsPagination

        page = StandardResultsPagination()
        items = page.paginate_queryset(qs, request, view=self)
        serializer = AuditLogSerializer(items, many=True)
        return page.get_paginated_response(serializer.data)


# ---------------------------------------------------------------------------
# Android app self-update (Capacitor APK)
# ---------------------------------------------------------------------------
class UpdateManifestView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        manifest = settings.UPDATE_DIR / "manifest.json"
        if not manifest.is_file():
            raise NotFound("No update has been published yet.")
        return Response(json.loads(manifest.read_text(encoding="utf-8")))


class UpdateApkView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        apk = settings.UPDATE_DIR / "app.apk"
        if not apk.is_file():
            raise Http404("No APK has been published yet.")
        return FileResponse(
            apk.open("rb"),
            as_attachment=True,
            filename="familyledger-android.apk",
            content_type="application/vnd.android.package-archive",
        )
