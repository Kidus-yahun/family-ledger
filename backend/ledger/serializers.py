from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from .models import AuditLog, Deposit, Family, User

MAX_AMOUNT = Decimal("9999999999.99")
MIN_DATE = timezone.datetime(2000, 1, 1).date()


class MemberSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="display_name", read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "name", "role"]


class FamilySerializer(serializers.ModelSerializer):
    class Meta:
        model = Family
        fields = ["id", "name"]


class UserSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="display_name", read_only=True)
    family = FamilySerializer(read_only=True)
    role_label = serializers.CharField(source="get_role_display", read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "name", "role", "role_label", "family", "phone"]


class AuditLogSerializer(serializers.ModelSerializer):
    actor = MemberSerializer(read_only=True)
    action_label = serializers.CharField(source="get_action_display", read_only=True)

    class Meta:
        model = AuditLog
        fields = ["id", "deposit_id", "actor", "action", "action_label", "changes", "created_at"]


class DepositSerializer(serializers.ModelSerializer):
    """Read serializer for deposits."""

    recorded_by = MemberSerializer(read_only=True)
    confirmed_by = MemberSerializer(read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    can_confirm = serializers.SerializerMethodField()
    can_dispute = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()

    class Meta:
        model = Deposit
        fields = [
            "id",
            "amount",
            "date",
            "description",
            "status",
            "status_label",
            "recorded_by",
            "confirmed_by",
            "confirmed_at",
            "dispute_reason",
            "duplicate_of",
            "created_at",
            "updated_at",
            "can_confirm",
            "can_dispute",
            "can_edit",
        ]

    def _request_user(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def get_can_confirm(self, obj: Deposit) -> bool:
        user = self._request_user()
        return bool(
            user
            and user.is_authenticated
            and user.id != obj.recorded_by_id
            and obj.status in {Deposit.Status.PENDING, Deposit.Status.DISPUTED}
            and obj.duplicate_of_id is None
        )

    def get_can_dispute(self, obj: Deposit) -> bool:
        user = self._request_user()
        return bool(
            user
            and user.is_authenticated
            and user.id != obj.recorded_by_id
            and obj.status in {Deposit.Status.PENDING, Deposit.Status.CONFIRMED}
        )

    def get_can_edit(self, obj: Deposit) -> bool:
        user = self._request_user()
        return bool(
            user
            and user.is_authenticated
            and user.id == obj.recorded_by_id
            and obj.status in {Deposit.Status.PENDING, Deposit.Status.DISPUTED}
            and obj.duplicate_of_id is None
        )


def validate_amount(value: Decimal) -> Decimal:
    if value <= 0:
        raise serializers.ValidationError("Amount must be greater than zero.")
    if value > MAX_AMOUNT:
        raise serializers.ValidationError("Amount is too large.")
    if value.as_tuple().exponent < -2:
        raise serializers.ValidationError("Amount can have at most 2 decimal places.")
    return value


def validate_deposit_date(value):
    if value > timezone.localdate():
        raise serializers.ValidationError("The deposit date cannot be in the future.")
    if value < MIN_DATE:
        raise serializers.ValidationError("The deposit date is too far in the past.")
    return value


class DepositCreateSerializer(serializers.ModelSerializer):
    acknowledge_duplicate = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = Deposit
        fields = ["amount", "date", "description", "acknowledge_duplicate"]

    def validate_amount(self, value):
        return validate_amount(value)

    def validate_date(self, value):
        return validate_deposit_date(value)

    def validate_description(self, value):
        if len(value) > 1000:
            raise serializers.ValidationError("Notes can be at most 1000 characters.")
        return value

    def validate(self, attrs):
        attrs.setdefault("date", timezone.localdate())
        return attrs


class DepositUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Deposit
        fields = ["amount", "date", "description"]

    def validate_amount(self, value):
        return validate_amount(value)

    def validate_date(self, value):
        return validate_deposit_date(value)

    def validate_description(self, value):
        if len(value) > 1000:
            raise serializers.ValidationError("Notes can be at most 1000 characters.")
        return value


class DisputeSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500, allow_blank=False)

    def validate_reason(self, value):
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("Please describe the problem (at least 3 characters).")
        return value


class DuplicateSerializer(serializers.Serializer):
    duplicate_of = serializers.UUIDField(allow_null=True)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(trim_whitespace=False)


class ChangePasswordSerializer(serializers.Serializer):
    current_password = serializers.CharField()
    new_password = serializers.CharField(min_length=8)
