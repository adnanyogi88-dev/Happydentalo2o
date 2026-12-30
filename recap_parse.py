"""Parse a branch WhatsApp recap (month tabs) exactly like the sheet-webhook Edge Function.
Usage in code: rows = parse_tab(values, month_idx, year); h = month_hash(rows)
values: list of rows (lists) incl. header row; cells may be str, int/float or datetime.
"""
import json, re, hashlib, datetime as dt

MONTHS = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus",
          "september", "oktober", "november", "desember"]
CHANNELS = {"META ADS": "META_ADS", "META": "META_ADS", "GOOGLE ADS": "GOOGLE_ADS", "GOOGLE": "GOOGLE_ADS",
            "LINKTREE": "LINKTREE", "TIKTOK": "TIKTOK", "FACEBOOK": "FACEBOOK"}


def s(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def phone(v):
    d = re.sub(r"\D", "", v)
    if not d:
        return None
    if d.startswith("0"):
        d = "62" + d[1:]
    elif d.startswith("8"):
        d = "62" + d
    return d


def money(v):
    t = re.sub(r"rp", "", v, count=1, flags=re.I)
    t = re.sub(r"\s", "", t)
    if not t:
        return None
    t = re.sub(r"[.,]\d{1,2}$", "", t)
    t = re.sub(r"[.,]", "", t)
    try:
        n = float(t)
    except ValueError:
        return None
    if n <= 0:
        return None
    return int(n) if n.is_integer() else n


def parse_date(cell):
    if isinstance(cell, (dt.datetime, dt.date)):
        return cell.day, cell.month
    v = s(cell)
    m = re.match(r"^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})", v)
    if m:
        return int(m[1]), int(m[2])
    m = re.match(r"^(\d{4})-(\d{1,2})-(\d{1,2})", v)
    if m:
        return int(m[3]), int(m[2])
    return None


def parse_tab(values, month_idx, year):
    import calendar
    rows, day = [], None
    last = calendar.monthrange(year, month_idx + 1)[1]
    for raw in values[1:]:
        raw = list(raw or []) + [None] * 8
        dcell = raw[0]
        d, name, wa, ch, pr, dl, act, rev = [s(x) for x in raw[:8]]
        if isinstance(raw[7], (int, float)) and not isinstance(raw[7], bool):
            rev = str(int(raw[7])) if float(raw[7]).is_integer() else str(raw[7])
        if isinstance(raw[2], (int, float)) and not isinstance(raw[2], bool):
            wa = str(int(raw[2]))
        pd = parse_date(dcell) if (d or isinstance(dcell, (dt.datetime, dt.date))) else None
        if pd:
            day = pd[0] if pd[1] == month_idx + 1 else None
        if not name and not wa and not ch:
            continue
        dd = day if day and day <= 31 else 1
        ck = ch.upper()
        rows.append({
            "date": f"{year}-{month_idx + 1:02d}-{min(dd, last):02d}",
            "name": name,
            "phone": phone(wa),
            "channel": CHANNELS.get(ck, "OTHER" if ck else None),
            "prospect": pr.upper() == "YES",
            "deal": dl.upper() == "YES",
            "treatment": act or None,
            "revenue": money(rev),
        })
    return rows


def month_hash(rows):
    return hashlib.sha256(json.dumps(rows, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()
