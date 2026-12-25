"""PDF and Excel report generation for deposits."""

import io
from decimal import Decimal

from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

NAVY = colors.HexColor("#0B1B33")
ACCENT = colors.HexColor("#2F6FED")
MUTED = colors.HexColor("#64748B")
LIGHT = colors.HexColor("#F1F5F9")

STATUS_COLORS = {
    "pending": colors.HexColor("#B45309"),
    "confirmed": colors.HexColor("#047857"),
    "disputed": colors.HexColor("#B91C1C"),
}


def _money(value: Decimal | None) -> str:
    return f"{Decimal(value or 0):,.2f} ETB"


def _totals(deposits) -> dict:
    totals = {"count": 0, "sum": Decimal("0"), "confirmed": Decimal("0"), "pending": Decimal("0")}
    for d in deposits:
        totals["count"] += 1
        totals["sum"] += d.amount
        if d.status == "confirmed":
            totals["confirmed"] += d.amount
        elif d.status == "pending":
            totals["pending"] += d.amount
    return totals


def _filter_summary(filters: dict) -> str:
    parts = []
    if filters.get("date_from") or filters.get("date_to"):
        parts.append(f"{filters.get('date_from') or 'beginning'} to {filters.get('date_to') or 'today'}")
    if filters.get("status"):
        parts.append(f"status: {filters['status']}")
    if filters.get("q"):
        parts.append(f'search: "{filters["q"]}"')
    return " · ".join(parts) if parts else "All transactions"


def build_pdf_report(deposits, family, generated_by, filters: dict) -> bytes:
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=landscape(A4),
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title="Family Ledger report",
        author="Family Ledger",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "TitleNavy", parent=styles["Title"], textColor=NAVY, fontSize=20, spaceAfter=2, alignment=0
    )
    subtitle = ParagraphStyle("Sub", parent=styles["Normal"], textColor=MUTED, fontSize=9)
    cell = ParagraphStyle("Cell", parent=styles["Normal"], fontSize=8, leading=10)
    right = ParagraphStyle("Right", parent=cell, alignment=TA_RIGHT)

    totals = _totals(deposits)
    story = [
        Paragraph(f"Family Ledger · {family.name}", title_style),
        Paragraph(
            f"{_filter_summary(filters)} &nbsp;|&nbsp; Generated {timezone.localtime():%d %b %Y %H:%M} "
            f"by {generated_by.display_name}",
            subtitle,
        ),
        Spacer(1, 6 * mm),
    ]

    summary_data = [
        ["Transactions", "Total recorded", "Confirmed", "Pending"],
        [str(totals["count"]), _money(totals["sum"]), _money(totals["confirmed"]), _money(totals["pending"])],
    ]
    summary_table = Table(summary_data, colWidths=[45 * mm, 55 * mm, 55 * mm, 55 * mm])
    summary_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), NAVY),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("BACKGROUND", (0, 1), (-1, 1), LIGHT),
                ("TEXTCOLOR", (0, 1), (-1, 1), NAVY),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica-Bold"),
                ("FONTSIZE", (0, 1), (-1, 1), 11),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("ROUNDEDCORNERS", [4, 4, 4, 4]),
            ]
        )
    )
    story += [summary_table, Spacer(1, 6 * mm)]

    header = ["Date", "Amount", "Status", "Recorded by", "Confirmed by", "Notes", "Ref"]
    rows = [header]
    for d in deposits:
        rows.append(
            [
                d.date.strftime("%d %b %Y"),
                Paragraph(_money(d.amount), right),
                Paragraph(d.get_status_display(), cell),
                Paragraph(d.recorded_by.display_name, cell),
                Paragraph(d.confirmed_by.display_name if d.confirmed_by else "—", cell),
                Paragraph((d.description or "—")[:90], cell),
                Paragraph(str(d.id)[:8], cell),
            ]
        )

    table = Table(rows, repeatRows=1, colWidths=[26 * mm, 32 * mm, 22 * mm, 34 * mm, 34 * mm, 88 * mm, 20 * mm])
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), NAVY),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, LIGHT]),
        ("LINEBELOW", (0, 0), (-1, -1), 0.25, colors.HexColor("#E2E8F0")),
    ]
    for index, d in enumerate(deposits, start=1):
        style.append(("TEXTCOLOR", (2, index), (2, index), STATUS_COLORS.get(d.status, NAVY)))
    table.setStyle(TableStyle(style))
    story.append(table)

    footer = ParagraphStyle("Footer", parent=subtitle, alignment=TA_RIGHT, spaceBefore=4 * mm)
    story.append(Paragraph("Family Ledger · private family financial record", footer))

    doc.build(story)
    return buffer.getvalue()


def build_excel_report(deposits, family, generated_by, filters: dict) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Summary"

    navy_fill = PatternFill("solid", fgColor="0B1B33")
    accent_fill = PatternFill("solid", fgColor="E8EEFB")
    white_bold = Font(color="FFFFFF", bold=True, size=12)
    thin = Side(style="thin", color="D9E2EC")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    totals = _totals(deposits)
    ws["A1"] = f"Family Ledger · {family.name}"
    ws["A1"].font = Font(bold=True, size=16, color="0B1B33")
    ws["A2"] = _filter_summary(filters)
    ws["A2"].font = Font(color="64748B", size=10)
    ws["A3"] = f"Generated {timezone.localtime():%d %b %Y %H:%M} by {generated_by.display_name}"
    ws["A3"].font = Font(color="64748B", size=10)

    summary_rows = [
        ("Transactions", totals["count"]),
        ("Total recorded (ETB)", float(totals["sum"])),
        ("Confirmed (ETB)", float(totals["confirmed"])),
        ("Pending (ETB)", float(totals["pending"])),
    ]
    row = 5
    for label, value in summary_rows:
        ws.cell(row=row, column=1, value=label).font = Font(bold=True, color="0B1B33")
        cell = ws.cell(row=row, column=2, value=value)
        cell.fill = accent_fill
        if isinstance(value, float):
            cell.number_format = '#,##0.00 "ETB"'
        row += 1

    deposits_sheet = wb.create_sheet("Deposits")
    headers = [
        "Date",
        "Amount (ETB)",
        "Status",
        "Recorded by",
        "Confirmed by",
        "Confirmed at",
        "Description",
        "Transaction ID",
        "Recorded at",
    ]
    deposits_sheet.append(headers)
    for col, _ in enumerate(headers, start=1):
        c = deposits_sheet.cell(row=1, column=col)
        c.fill = navy_fill
        c.font = white_bold
        c.border = border
        c.alignment = Alignment(vertical="center")

    for d in deposits:
        deposits_sheet.append(
            [
                d.date,
                float(d.amount),
                d.get_status_display(),
                d.recorded_by.display_name,
                d.confirmed_by.display_name if d.confirmed_by else "—",
                timezone.localtime(d.confirmed_at).replace(tzinfo=None) if d.confirmed_at else "—",
                d.description or "",
                str(d.id),
                timezone.localtime(d.created_at).replace(tzinfo=None),
            ]
        )

    widths = [12, 14, 12, 16, 16, 18, 42, 38, 18]
    for i, width in enumerate(widths, start=1):
        deposits_sheet.column_dimensions[get_column_letter(i)].width = width
    deposits_sheet.freeze_panes = "A2"
    deposits_sheet.auto_filter.ref = f"A1:I{deposits_sheet.max_row}"
    for row_cells in deposits_sheet.iter_rows(min_row=2, max_row=deposits_sheet.max_row):
        for c in row_cells:
            c.border = border
        row_cells[0].number_format = "DD MMM YYYY"
        row_cells[1].number_format = "#,##0.00"
        row_cells[5].number_format = "DD MMM YYYY HH:MM"
        row_cells[8].number_format = "DD MMM YYYY HH:MM"

    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 18

    buffer = io.BytesIO()
    wb.save(buffer)
    return buffer.getvalue()
