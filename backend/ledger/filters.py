"""Shared filtering for the deposit list, summaries and exports."""

from datetime import date, timedelta

from django.db.models import QuerySet
from rest_framework.exceptions import ValidationError

ALLOWED_ORDERING = {
    "date": "date",
    "-date": "-date",
    "amount": "amount",
    "-amount": "-amount",
    "created_at": "created_at",
    "-created_at": "-created_at",
    "status": "status",
    "-status": "-status",
}


def parse_date_param(params, name: str) -> date | None:
    raw = params.get(name)
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise ValidationError({name: "Use the YYYY-MM-DD format."})


def filter_deposits(qs: QuerySet, params) -> QuerySet:
    status = params.get("status")
    if status:
        if status not in {"pending", "confirmed", "disputed"}:
            raise ValidationError({"status": "Must be pending, confirmed or disputed."})
        qs = qs.filter(status=status)

    recorded_by = params.get("recorded_by")
    if recorded_by and str(recorded_by).isdigit():
        qs = qs.filter(recorded_by_id=int(recorded_by))

    date_from = parse_date_param(params, "date_from")
    date_to = parse_date_param(params, "date_to")
    if date_from and date_to and date_from > date_to:
        raise ValidationError({"date_from": "Start date must be before the end date."})
    if date_from:
        qs = qs.filter(date__gte=date_from)
    if date_to:
        qs = qs.filter(date__lte=date_to)

    month = params.get("month")
    if month:
        try:
            year_str, month_str = month.split("-")
            first = date(int(year_str), int(month_str), 1)
        except (ValueError, AttributeError):
            raise ValidationError({"month": "Use the YYYY-MM format."})
        last = (first.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
        qs = qs.filter(date__range=(first, last))

    year = params.get("year")
    if year:
        try:
            qs = qs.filter(date__year=int(year))
        except ValueError:
            raise ValidationError({"year": "Use a four digit year."})

    q = (params.get("q") or "").strip()
    if q:
        qs = qs.filter(description__icontains=q)

    ordering = params.get("ordering")
    if ordering:
        if ordering not in ALLOWED_ORDERING:
            raise ValidationError({"ordering": f"Allowed values: {', '.join(sorted(ALLOWED_ORDERING))}."})
        qs = qs.order_by(ALLOWED_ORDERING[ordering], "-created_at")
    return qs
