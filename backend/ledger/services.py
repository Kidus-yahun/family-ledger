from datetime import date, timedelta
from decimal import Decimal

from .models import AuditLog, Deposit, Family, User


def record_audit(deposit: Deposit | None, actor: User, action: str, changes: dict | None = None) -> AuditLog:
    return AuditLog.objects.create(
        deposit=deposit, actor=actor, action=action, changes=changes or {}
    )


def find_possible_duplicates(
    family: Family,
    amount: Decimal,
    deposit_date: date,
    exclude_id=None,
    day_tolerance: int = 0,
) -> "list[Deposit]":
    """Deposits of the same family with the same amount near the same date."""
    qs = Deposit.objects.filter(
        family=family,
        amount=amount,
        date__range=(deposit_date - timedelta(days=day_tolerance), deposit_date + timedelta(days=day_tolerance)),
    ).select_related("recorded_by", "confirmed_by")
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    return list(qs.order_by("-date", "-created_at")[:10])
