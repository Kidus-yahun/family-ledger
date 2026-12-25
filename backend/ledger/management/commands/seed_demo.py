"""Create a demo family with two accounts and a few months of deposits."""

import random
from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.utils import timezone

from ledger.models import AuditLog, Deposit, Family, User


class Command(BaseCommand):
    help = "Seed a demo family (father + mother) with sample deposits."

    def add_arguments(self, parser):
        parser.add_argument("--password", default="Family2026!", help="Password for both demo accounts.")
        parser.add_argument("--reset", action="store_true", help="Delete existing demo deposits first.")

    def handle(self, *args, **options):
        password = options["password"]
        family, _ = Family.objects.get_or_create(name="Tesfaye Family")

        father, _ = User.objects.get_or_create(
            username="father",
            defaults={"first_name": "Abebe", "last_name": "Tesfaye", "role": User.Role.FATHER, "family": family},
        )
        mother, _ = User.objects.get_or_create(
            username="mother",
            defaults={"first_name": "Tigist", "last_name": "Tesfaye", "role": User.Role.MOTHER, "family": family},
        )
        for user in (father, mother):
            user.family = family
            user.set_password(password)
            user.save()

        if options["reset"]:
            Deposit.objects.filter(family=family).delete()

        if Deposit.objects.filter(family=family).exists():
            self.stdout.write(self.style.WARNING("Deposits already exist; skipping sample data (use --reset)."))
        else:
            self._create_samples(family, father, mother)

        self.stdout.write(self.style.SUCCESS("Demo family ready."))
        self.stdout.write(f"  Father login: father / {password}")
        self.stdout.write(f"  Mother login: mother / {password}")

    def _create_samples(self, family, father, mother):
        rng = random.Random(42)
        today = timezone.localdate()
        notes = [
            "Daily household money",
            "Market and groceries",
            "Children's school needs",
            "Transport money",
            "Medicine and health",
            "",
            "",
            "Saved for the holiday",
        ]
        created = 0
        for month_offset in range(5, -1, -1):
            cursor = today.replace(day=1)
            for _ in range(month_offset):
                cursor = (cursor - timedelta(days=1)).replace(day=1)
            days_in_month = ((cursor.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)).day
            for day in range(1, days_in_month + 1):
                deposit_date = cursor.replace(day=day)
                if deposit_date > today:
                    break
                if rng.random() < 0.35:
                    continue
                amount = Decimal(rng.choice([50, 100, 150, 200, 250, 300, 400, 500, 750, 1000]))
                recorder, receiver = (father, mother) if rng.random() < 0.9 else (mother, father)
                deposit = Deposit.objects.create(
                    family=family,
                    amount=amount,
                    date=deposit_date,
                    description=rng.choice(notes),
                    recorded_by=recorder,
                )
                roll = rng.random()
                recent = (today - deposit_date).days <= 4
                if roll < (0.45 if recent else 0.92):
                    deposit.status = Deposit.Status.CONFIRMED
                    deposit.confirmed_by = receiver
                    deposit.confirmed_at = timezone.now() - timedelta(days=rng.randint(0, 30))
                elif roll < 0.97:
                    deposit.status = Deposit.Status.PENDING
                else:
                    deposit.status = Deposit.Status.DISPUTED
                    deposit.dispute_reason = "Amount does not match what I received."
                deposit.save()
                AuditLog.objects.create(
                    deposit=deposit,
                    actor=recorder,
                    action=AuditLog.Action.CREATED,
                    changes={"amount": str(amount), "date": deposit_date.isoformat()},
                )
                if deposit.status == Deposit.Status.CONFIRMED:
                    AuditLog.objects.create(
                        deposit=deposit,
                        actor=receiver,
                        action=AuditLog.Action.CONFIRMED,
                        changes={"status": {"old": "pending", "new": "confirmed"}},
                    )
                elif deposit.status == Deposit.Status.DISPUTED:
                    AuditLog.objects.create(
                        deposit=deposit,
                        actor=receiver,
                        action=AuditLog.Action.DISPUTED,
                        changes={"reason": deposit.dispute_reason},
                    )
                created += 1
        self.stdout.write(f"Created {created} sample deposits.")
