"""Deterministic triage of bounded, untrusted plain-text recruitment messages."""

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, datetime

RULES = {
    "application_confirmation": r"application (?:was )?received|received your application|permohonan (?:anda )?(?:telah )?diterima",
    "screening": r"screening (?:call|interview|questionnaire)|phone screen|saringan awal|panggilan saringan",
    "interview_invitation": r"interview invitation|invite you (?:to|for) (?:an? )?interview|jemputan temu\s?duga",
    "interview_confirmation": r"interview (?:is )?confirmed|interview confirmation|pengesahan temu\s?duga|temu\s?duga disahkan",
    "interview_reschedule": r"(?:reschedule|rescheduling) (?:your |the )?interview|interview reschedul(?:ed|ing)|penjadualan semula temu\s?duga|temu\s?duga dijadualkan semula",
    "interview_cancellation": r"interview (?:has been |is )?cancel(?:led|ed)|interview cancellation|temu\s?duga dibatalkan|pembatalan temu\s?duga",
    "assessment": r"technical assessment|coding assessment|assessment invitation|penilaian teknikal|ujian teknikal",
    "document_request": r"(?:request for|submit|send us) (?:your )?(?:cv|resume|documents)|(?:cv|document) request|permintaan (?:cv|resume|dokumen)",
    "salary_request": r"salary expectations|expected salary|salary information request|jangkaan gaji|gaji yang dijangkakan",
    "follow_up": r"application follow.up|follow.up on (?:your |my )?application|susulan permohonan",
    "rejection": r"application (?:was )?unsuccessful|not (?:be )?moving forward|permohonan (?:anda )?tidak berjaya|dukacita dimaklumkan",
    "offer": r"offer of employment|job offer|tawaran (?:kerja|pekerjaan|jawatan)",
}
SIGNALS = {name: re.compile(rf"\b(?:{pattern})\b") for name, pattern in RULES.items()}
CONTEXT = re.compile(
    r"\b(?:job application|recruitment|interview|recruiter|jobstreet|myfuturejobs|cv|resume|permohonan|temu\s?duga|pengambilan|jawatan)\b"
)
QUOTED = re.compile(
    r"^(?:-{2,}\s*)?(?:original message|forwarded message|mesej asal|mesej dimajukan)\b|^on .+ wrote:$|^pada .+ menulis:$"
)
FIELDS = {
    "company": {"company", "syarikat"},
    "position": {"position", "job title", "jawatan"},
    "recruiter": {"recruiter", "perekrut"},
    "reference": {"application reference", "rujukan permohonan"},
    "interview_at": {"interview time", "masa temu duga"},
    "assessment_due": {"assessment deadline", "tarikh akhir penilaian"},
    "requested_action": {"requested action", "tindakan diminta"},
}
SAFE_ACTIONS = {
    "confirm availability": "Confirm availability",
    "sahkan ketersediaan": "Confirm availability",
    "provide salary expectations": "Provide salary expectations",
    "nyatakan jangkaan gaji": "Provide salary expectations",
    "prepare requested documents": "Prepare requested documents",
    "sediakan dokumen yang diminta": "Prepare requested documents",
    "complete assessment": "Complete assessment",
    "lengkapkan penilaian": "Complete assessment",
}


@dataclass(frozen=True, slots=True)
class Classification:
    event: str
    company: str | None = None
    position: str | None = None
    recruiter: str | None = None
    reference: str | None = None
    interview_at: datetime | None = None
    assessment_due: date | None = None
    requested_action: str | None = None

    @property
    def requires_review(self) -> bool:
        return self.event != "unrelated"


def _normalized(text: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def _lines(body: str) -> list[str]:
    result = []
    for raw in body[:16_384].splitlines()[:200]:
        line = raw.strip()
        if QUOTED.search(_normalized(line)):
            break
        if line and not line.startswith(">"):
            result.append(line)
    return result


def _field(lines: list[str], name: str) -> str | None:
    values: set[str] = set()
    for line in lines:
        label, separator, value = line.partition(":")
        if separator and _normalized(label) in FIELDS[name]:
            value = value.strip()
            if (
                not 1 <= len(value) <= 160
                or any(unicodedata.category(char).startswith("C") for char in value)
                or re.search(r"://|www\.|mailto:|tel:|[<>{}@＠]", value, re.I)
            ):
                return None
            values.add(value)
    return next(iter(values)) if len(values) == 1 else None


def _timestamp(raw: str | None) -> datetime | None:
    if not raw or not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})", raw
    ):
        return None
    try:
        return datetime.fromisoformat(raw)
    except ValueError:
        return None


def _date(raw: str | None) -> date | None:
    if not raw or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def classify(subject: str, plain_text: str) -> Classification:
    heading = _normalized(subject[:512])
    lines = _lines(plain_text)
    paragraphs = [
        _normalized(line)
        for line in lines
        if not any(
            _normalized(line.partition(":")[0]) in labels for labels in FIELDS.values()
        )
    ]
    if re.match(r"(?:re|fw|fwd|balas)\s*:", heading):
        heading = ""  # A reply/forward subject is old context, not new evidence.
        prior_context = bool(CONTEXT.search(_normalized(subject[:512]))) or any(
            signal.search(_normalized(subject[:512])) for signal in SIGNALS.values()
        )
    else:
        prior_context = False
    strong = {name for name, signal in SIGNALS.items() if signal.search(heading)}
    evidence = strong or {
        name
        for name, signal in SIGNALS.items()
        if any(signal.search(line) for line in paragraphs)
    }
    if len(evidence) == 1:
        event = next(iter(evidence))
    elif (
        evidence
        or prior_context
        or CONTEXT.search(heading)
        or any(CONTEXT.search(line) for line in paragraphs)
    ):
        event = "ambiguous"
    else:
        return Classification("unrelated")
    reference = _field(lines, "reference")
    action = _field(lines, "requested_action")
    return Classification(
        event=event,
        company=_field(lines, "company"),
        position=_field(lines, "position"),
        recruiter=_field(lines, "recruiter"),
        reference=reference
        if reference and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]{0,79}", reference)
        else None,
        interview_at=_timestamp(_field(lines, "interview_at")),
        assessment_due=_date(_field(lines, "assessment_due")),
        requested_action=SAFE_ACTIONS.get(_normalized(action)) if action else None,
    )
