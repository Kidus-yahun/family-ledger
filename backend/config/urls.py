import mimetypes
from pathlib import Path

from django.conf import settings
from django.contrib import admin
from django.http import FileResponse, HttpResponse
from django.urls import include, path, re_path
from django.views.static import serve


def _dist_file(relative: str) -> Path | None:
    """Resolve a file inside the frontend build folder, safely."""
    dist = settings.FRONTEND_DIST.resolve()
    candidate = (dist / relative).resolve()
    if dist not in candidate.parents or not candidate.is_file():
        return None
    return candidate


def spa(request, path=""):
    """Serve the built React app (single page application) from Django."""
    asset = _dist_file(path) if path else None
    if asset is not None:
        content_type, _ = mimetypes.guess_type(asset.name)
        return HttpResponse(asset.read_bytes(), content_type=content_type or "application/octet-stream")

    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        return HttpResponse(
            "<h1>Family Ledger API</h1><p>The API is running. The frontend build was not found "
            f"at <code>{settings.FRONTEND_DIST}</code>. Run <code>npm run build</code> in the frontend "
            "folder, or use the Vite dev server at <a href='http://localhost:5173'>http://localhost:5173</a>.</p>",
            status=200,
        )
    return HttpResponse(index.read_bytes(), content_type="text/html")


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/", include("ledger.urls")),
    re_path(
        r"^assets/(?P<path>.*)$",
        serve,
        {"document_root": settings.FRONTEND_DIST / "assets"},
    ),
]

urlpatterns += [
    re_path(r"^(?!api/|admin/|assets/)(?P<path>.*)$", spa),
]
