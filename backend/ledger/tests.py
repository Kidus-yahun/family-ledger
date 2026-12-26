import json
import tempfile
from datetime import timedelta
from decimal import Decimal
from pathlib import Path

from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from .models import AuditLog, Deposit, Family, User


class BaseLedgerTest(APITestCase):
    def setUp(self):
        self.family = Family.objects.create(name="Test Family")
        self.other_family = Family.objects.create(name="Other Family")
        self.father = User.objects.create_user(
            username="father", password="StrongPass123!", role=User.Role.FATHER, family=self.family
        )
        self.mother = User.objects.create_user(
            username="mother", password="StrongPass123!", role=User.Role.MOTHER, family=self.family
        )
        self.stranger = User.objects.create_user(
            username="stranger", password="StrongPass123!", role=User.Role.FATHER, family=self.other_family
        )
        self.today = timezone.localdate()

    def deposit(self, user=None, **kwargs):
        data = {
            "family": self.family,
            "amount": Decimal("250.00"),
            "date": self.today,
            "recorded_by": user or self.father,
        }
        data.update(kwargs)
        return Deposit.objects.create(**data)


class AuthTests(BaseLedgerTest):
    def test_anonymous_cannot_access_api(self):
        response = self.client.get("/api/deposits/")
        self.assertIn(response.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_login_and_me(self):
        response = self.client.post("/api/auth/login/", {"username": "father", "password": "StrongPass123!"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["role"], "father")
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, status.HTTP_200_OK)
        self.assertEqual(me.data["username"], "father")

    def test_bad_password_rejected(self):
        response = self.client.post("/api/auth/login/", {"username": "father", "password": "nope"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_logout(self):
        self.client.force_login(self.father)
        response = self.client.post("/api/auth/logout/")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertIn(
            self.client.get("/api/auth/me/").status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    def test_change_password(self):
        self.client.force_login(self.father)
        response = self.client.post(
            "/api/auth/password/",
            {"current_password": "StrongPass123!", "new_password": "EvenStronger456!"},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.father.refresh_from_db()
        self.assertTrue(self.father.check_password("EvenStronger456!"))


class DepositCreationTests(BaseLedgerTest):
    def setUp(self):
        super().setUp()
        self.client.force_login(self.father)

    def test_create_deposit(self):
        response = self.client.post(
            "/api/deposits/", {"amount": "150.50", "date": self.today.isoformat(), "description": "Market"}
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data["status"], "pending")
        self.assertEqual(response.data["recorded_by"]["username"], "father")
        deposit = Deposit.objects.get(pk=response.data["id"])
        self.assertEqual(deposit.family, self.family)
        self.assertTrue(deposit.audit_entries.filter(action=AuditLog.Action.CREATED).exists())

    def test_amount_must_be_positive(self):
        for amount in ["0", "-5", "abc"]:
            response = self.client.post("/api/deposits/", {"amount": amount, "date": self.today.isoformat()})
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, amount)

    def test_amount_two_decimals_only(self):
        response = self.client.post("/api/deposits/", {"amount": "10.999", "date": self.today.isoformat()})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_future_date_rejected(self):
        tomorrow = (self.today + timedelta(days=1)).isoformat()
        response = self.client.post("/api/deposits/", {"amount": "10", "date": tomorrow})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_duplicate_requires_acknowledgement(self):
        self.deposit(amount=Decimal("300.00"))
        response = self.client.post(
            "/api/deposits/", {"amount": "300.00", "date": self.today.isoformat()}
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(response.data["duplicates"][0]["amount"], "300.00")

        response = self.client.post(
            "/api/deposits/",
            {"amount": "300.00", "date": self.today.isoformat(), "acknowledge_duplicate": True},
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_duplicate_check_endpoint(self):
        existing = self.deposit(amount=Decimal("99.00"))
        response = self.client.get(
            f"/api/deposits/duplicates/?amount=99.00&date={self.today.isoformat()}"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], str(existing.id))

    def test_delete_not_allowed(self):
        deposit = self.deposit()
        response = self.client.delete(f"/api/deposits/{deposit.id}/")
        self.assertEqual(response.status_code, status.HTTP_405_METHOD_NOT_ALLOWED)
        self.assertTrue(Deposit.objects.filter(pk=deposit.pk).exists())


class DepositVisibilityTests(BaseLedgerTest):
    def test_other_family_cannot_see_deposits(self):
        deposit = self.deposit()
        self.client.force_login(self.stranger)
        listing = self.client.get("/api/deposits/")
        self.assertEqual(listing.data["count"], 0)
        detail = self.client.get(f"/api/deposits/{deposit.id}/")
        self.assertEqual(detail.status_code, status.HTTP_404_NOT_FOUND)

    def test_both_parents_share_records(self):
        self.deposit()
        self.client.force_login(self.mother)
        response = self.client.get("/api/deposits/")
        self.assertEqual(response.data["count"], 1)


class DepositWorkflowTests(BaseLedgerTest):
    def test_mother_confirms_father_deposit(self):
        deposit = self.deposit()
        self.client.force_login(self.mother)
        response = self.client.post(f"/api/deposits/{deposit.id}/confirm/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        deposit.refresh_from_db()
        self.assertEqual(deposit.status, Deposit.Status.CONFIRMED)
        self.assertEqual(deposit.confirmed_by, self.mother)
        self.assertIsNotNone(deposit.confirmed_at)
        self.assertTrue(deposit.audit_entries.filter(action=AuditLog.Action.CONFIRMED).exists())

    def test_cannot_confirm_own_deposit(self):
        deposit = self.deposit(user=self.father)
        self.client.force_login(self.father)
        response = self.client.post(f"/api/deposits/{deposit.id}/confirm/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_double_confirm_rejected(self):
        deposit = self.deposit()
        self.client.force_login(self.mother)
        self.client.post(f"/api/deposits/{deposit.id}/confirm/")
        response = self.client.post(f"/api/deposits/{deposit.id}/confirm/")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dispute_requires_reason(self):
        deposit = self.deposit()
        self.client.force_login(self.mother)
        response = self.client.post(f"/api/deposits/{deposit.id}/dispute/", {"reason": ""})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dispute_confirmed_deposit(self):
        deposit = self.deposit(status=Deposit.Status.CONFIRMED, confirmed_by=self.mother, confirmed_at=timezone.now())
        self.client.force_login(self.mother)
        response = self.client.post(
            f"/api/deposits/{deposit.id}/dispute/", {"reason": "The amount is different from what I received."}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        deposit.refresh_from_db()
        self.assertEqual(deposit.status, Deposit.Status.DISPUTED)
        self.assertIsNone(deposit.confirmed_by)
        self.assertIn("amount", deposit.dispute_reason)

    def test_recorder_cannot_dispute_own(self):
        deposit = self.deposit()
        self.client.force_login(self.father)
        response = self.client.post(f"/api/deposits/{deposit.id}/dispute/", {"reason": "wrong"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_recorder_can_edit_pending_and_correction_resets_dispute(self):
        deposit = self.deposit(status=Deposit.Status.DISPUTED, dispute_reason="wrong amount")
        self.client.force_login(self.father)
        response = self.client.patch(f"/api/deposits/{deposit.id}/", {"amount": "260.00"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        deposit.refresh_from_db()
        self.assertEqual(deposit.amount, Decimal("260.00"))
        self.assertEqual(deposit.status, Deposit.Status.PENDING)
        self.assertEqual(deposit.dispute_reason, "")
        entry = deposit.audit_entries.filter(action=AuditLog.Action.UPDATED).first()
        self.assertEqual(entry.changes["amount"], {"old": "250.00", "new": "260.00"})

    def test_other_user_cannot_edit(self):
        deposit = self.deposit()
        self.client.force_login(self.mother)
        response = self.client.patch(f"/api/deposits/{deposit.id}/", {"amount": "1.00"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_confirmed_deposit_cannot_be_edited(self):
        deposit = self.deposit(status=Deposit.Status.CONFIRMED, confirmed_by=self.mother)
        self.client.force_login(self.father)
        response = self.client.patch(f"/api/deposits/{deposit.id}/", {"amount": "1.00"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_duplicate_flag_and_unlink(self):
        original = self.deposit(amount=Decimal("500.00"))
        twin = self.deposit(amount=Decimal("500.00"))
        self.client.force_login(self.mother)
        response = self.client.post(f"/api/deposits/{twin.id}/duplicate/", {"duplicate_of": str(original.id)})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        twin.refresh_from_db()
        self.assertEqual(twin.duplicate_of, original)
        self.assertEqual(twin.status, Deposit.Status.DISPUTED)

        confirm = self.client.post(f"/api/deposits/{twin.id}/confirm/")
        self.assertEqual(confirm.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            f"/api/deposits/{twin.id}/duplicate/", {"duplicate_of": None}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        twin.refresh_from_db()
        self.assertIsNone(twin.duplicate_of)
        self.assertEqual(twin.status, Deposit.Status.PENDING)
        self.assertTrue(twin.audit_entries.filter(action=AuditLog.Action.DUPLICATE_RESOLVED).exists())


class FilteringTests(BaseLedgerTest):
    def setUp(self):
        super().setUp()
        self.client.force_login(self.father)
        self.today_dep = self.deposit(amount=Decimal("100"), date=self.today, description="eggs and milk")
        self.old_dep = self.deposit(
            amount=Decimal("700"), date=self.today - timedelta(days=40), description="school fees",
            status=Deposit.Status.CONFIRMED, confirmed_by=self.mother,
        )

    def test_status_filter(self):
        response = self.client.get("/api/deposits/?status=confirmed")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], str(self.old_dep.id))

    def test_date_range_filter(self):
        start = (self.today - timedelta(days=7)).isoformat()
        response = self.client.get(f"/api/deposits/?date_from={start}")
        self.assertEqual(response.data["count"], 1)

    def test_search_filter(self):
        response = self.client.get("/api/deposits/?q=eggs")
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(response.data["results"][0]["id"], str(self.today_dep.id))

    def test_invalid_date_filter(self):
        response = self.client.get("/api/deposits/?date_from=not-a-date")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class DashboardTests(BaseLedgerTest):
    def test_dashboard_totals(self):
        self.deposit(amount=Decimal("100.00"), date=self.today)
        self.deposit(
            amount=Decimal("200.00"), date=self.today, status=Deposit.Status.CONFIRMED,
            confirmed_by=self.mother,
        )
        self.deposit(amount=Decimal("50.00"), date=self.today - timedelta(days=400))

        self.client.force_login(self.mother)
        response = self.client.get("/api/dashboard/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        totals = response.data["totals"]
        self.assertEqual(totals["month_deposited"], "300.00")
        self.assertEqual(totals["total_confirmed"], "200.00")
        self.assertEqual(totals["total_pending"], "150.00")
        self.assertEqual(totals["count"], 3)
        self.assertEqual(len(response.data["monthly_chart"]), 12)
        self.assertEqual(len(response.data["recent"]), 3)

    def test_summary_grouping(self):
        self.deposit(amount=Decimal("100.00"), date=self.today)
        self.deposit(amount=Decimal("50.00"), date=self.today)
        self.client.force_login(self.father)
        response = self.client.get("/api/reports/summary/?period=daily")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["rows"]), 1)
        self.assertEqual(response.data["rows"][0]["deposited"], "150.00")
        self.assertEqual(response.data["rows"][0]["count"], 2)

    def test_summary_bad_period(self):
        self.client.force_login(self.father)
        response = self.client.get("/api/reports/summary/?period=hourly")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ExportTests(BaseLedgerTest):
    def setUp(self):
        super().setUp()
        self.deposit(amount=Decimal("123.45"), description="Export me")
        self.client.force_login(self.father)

    def test_pdf_export(self):
        response = self.client.get("/api/reports/export/pdf/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertTrue(response.content.startswith(b"%PDF"))

    def test_excel_export(self):
        response = self.client.get("/api/reports/export/excel/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("spreadsheetml", response["Content-Type"])
        self.assertTrue(response.content.startswith(b"PK"))

    def test_audit_list_scoped_to_family(self):
        other = Deposit.objects.create(
            family=self.other_family, amount=Decimal("5"), date=self.today, recorded_by=self.stranger
        )
        AuditLog.objects.create(deposit=other, actor=self.stranger, action=AuditLog.Action.CREATED)
        response = self.client.get("/api/audit/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = {entry["deposit_id"] for entry in response.data["results"]}
        self.assertNotIn(str(other.id), ids)

class MobileAuthTests(BaseLedgerTest):
    def login_token(self, username="father"):
        response = self.client.post("/api/auth/token/", {"username": username, "password": "StrongPass123!"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data["token"]

    def test_login_returns_token_and_token_authenticates(self):
        token = self.login_token()
        self.assertTrue(token)
        self.client.cookies.clear()
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        me = self.client.get("/api/auth/me/")
        self.assertEqual(me.status_code, status.HTTP_200_OK)
        self.assertEqual(me.data["username"], "father")
        created = self.client.post("/api/deposits/", {"amount": "10.00", "date": self.today.isoformat()})
        self.assertEqual(created.status_code, status.HTTP_201_CREATED)

    def test_token_logout_invalidates_token(self):
        token = self.login_token()
        self.client.cookies.clear()
        self.client.credentials(HTTP_AUTHORIZATION=f"Token {token}")
        self.assertEqual(self.client.post("/api/auth/logout/").status_code, status.HTTP_204_NO_CONTENT)
        me = self.client.get("/api/auth/me/")
        self.assertIn(me.status_code, (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN))

    def test_export_accepts_token_query_param(self):
        self.deposit(amount=Decimal("123.45"), description="Export me")
        token = self.login_token()
        self.client.cookies.clear()
        self.client.credentials()
        response = self.client.get(f"/api/reports/export/pdf/?api_token={token}")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(response.content.startswith(b"%PDF"))

    def test_cors_preflight_allows_capacitor_origin(self):
        response = self.client.options(
            "/api/auth/login/",
            HTTP_ORIGIN="http://localhost",
            HTTP_ACCESS_CONTROL_REQUEST_METHOD="POST",
            HTTP_ACCESS_CONTROL_REQUEST_HEADERS="authorization,content-type",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response["Access-Control-Allow-Origin"], "http://localhost")


class UpdateEndpointTests(BaseLedgerTest):
    def test_manifest_missing_returns_404(self):
        with tempfile.TemporaryDirectory() as tmp, override_settings(UPDATE_DIR=Path(tmp) / "missing"):
            response = self.client.get("/api/update/manifest/")
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
            apk = self.client.get("/api/update/app.apk/")
            self.assertEqual(apk.status_code, status.HTTP_404_NOT_FOUND)

    def test_published_update_is_public(self):
        with tempfile.TemporaryDirectory() as tmp:
            update_dir = Path(tmp)
            (update_dir / "manifest.json").write_text(
                json.dumps({"version": "9.9.9", "url": "/api/update/app.apk/"}),
                encoding="utf-8",
            )
            (update_dir / "app.apk").write_bytes(b"PK-fake-apk")
            with override_settings(UPDATE_DIR=update_dir):
                manifest = self.client.get("/api/update/manifest/")
                self.assertEqual(manifest.status_code, status.HTTP_200_OK)
                self.assertEqual(manifest.data["version"], "9.9.9")
                apk = self.client.get("/api/update/app.apk/")
                self.assertEqual(apk.status_code, status.HTTP_200_OK)
                self.assertEqual(apk["Content-Type"], "application/vnd.android.package-archive")
                self.assertEqual(b"".join(apk.streaming_content), b"PK-fake-apk")
