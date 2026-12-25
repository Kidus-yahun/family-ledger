from django.contrib import admin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin

from .models import AuditLog, Deposit, Family, User


@admin.register(Family)
class FamilyAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "created_at")
    search_fields = ("name",)


@admin.register(User)
class UserAdmin(DjangoUserAdmin):
    list_display = ("username", "first_name", "last_name", "role", "family", "is_staff")
    list_filter = ("role", "family", "is_staff", "is_active")
    fieldsets = DjangoUserAdmin.fieldsets + (
        ("Family Ledger", {"fields": ("role", "family", "phone")}),
    )
    add_fieldsets = DjangoUserAdmin.add_fieldsets + (
        ("Family Ledger", {"fields": ("role", "family", "phone")}),
    )


@admin.register(Deposit)
class DepositAdmin(admin.ModelAdmin):
    list_display = ("date", "amount", "status", "recorded_by", "confirmed_by", "created_at")
    list_filter = ("status", "family", "recorded_by")
    search_fields = ("description", "id")
    readonly_fields = ("id", "created_at", "updated_at", "confirmed_at")
    date_hierarchy = "date"


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "deposit")
    list_filter = ("action", "actor")
    readonly_fields = ("deposit", "actor", "action", "changes", "created_at")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
