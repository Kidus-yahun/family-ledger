from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    AuditListView,
    ChangePasswordView,
    CsrfView,
    DashboardView,
    DepositViewSet,
    ExportExcelView,
    ExportPdfView,
    LoginView,
    LogoutView,
    MembersView,
    MeView,
    SummaryView,
    TokenLoginView,
    UpdateApkView,
    UpdateManifestView,
)

router = DefaultRouter()
router.register("deposits", DepositViewSet, basename="deposit")

urlpatterns = [
    path("auth/csrf/", CsrfView.as_view(), name="auth-csrf"),
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/token/", TokenLoginView.as_view(), name="auth-token"),
    path("auth/logout/", LogoutView.as_view(), name="auth-logout"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("auth/password/", ChangePasswordView.as_view(), name="auth-password"),
    path("members/", MembersView.as_view(), name="members"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("reports/summary/", SummaryView.as_view(), name="reports-summary"),
    path("reports/export/pdf/", ExportPdfView.as_view(), name="export-pdf"),
    path("reports/export/excel/", ExportExcelView.as_view(), name="export-excel"),
    path("audit/", AuditListView.as_view(), name="audit-list"),
    path("update/manifest/", UpdateManifestView.as_view(), name="update-manifest"),
    path("update/app.apk/", UpdateApkView.as_view(), name="update-apk"),
    path("", include(router.urls)),
]
