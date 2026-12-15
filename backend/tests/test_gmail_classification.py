import importlib

import pytest


def classify(subject: str, body: str):
    return importlib.import_module("careersync.gmail_classification").classify(
        subject, body
    )


@pytest.mark.parametrize(
    ("subject", "body", "event"),
    [
        (
            "JobStreet: Application received",
            "Position: Data Analyst",
            "application_confirmation",
        ),
        ("LinkedIn: Initial screening call", "Company: Fable Data", "screening"),
        ("Jemputan temu duga", "Jawatan: Jurutera Perisian", "interview_invitation"),
        ("Interview confirmed", "Company: Fable Data", "interview_confirmation"),
        (
            "Penjadualan semula temu duga",
            "Masa temu duga: 2026-12-18T14:00:00+08:00",
            "interview_reschedule",
        ),
        ("Temu duga dibatalkan", "", "interview_cancellation"),
        (
            "MYFutureJobs: Penilaian teknikal",
            "Tarikh akhir penilaian: 2026-12-23",
            "assessment",
        ),
        ("Permintaan CV", "", "document_request"),
        ("Jangkaan gaji", "", "salary_request"),
        ("Susulan permohonan", "", "follow_up"),
        ("Permohonan tidak berjaya", "", "rejection"),
        ("Offer of employment", "", "offer"),
        ("Parcel delivery confirmation", "Your order was delivered.", "unrelated"),
        (
            "Update on your job application",
            "Please see our earlier message.",
            "ambiguous",
        ),
        ("Interview invitation and offer of employment", "", "ambiguous"),
        (
            "Interview cancelled",
            "Prior interview invitation: Monday.",
            "interview_cancellation",
        ),
        ("Fwd: Application received", "", "ambiguous"),
    ],
)
def test_bilingual_recruitment_signals(subject: str, body: str, event: str):
    assert classify(subject, body).event == event


def test_extract_only_explicit_plain_text_fields():
    result = classify(
        "Jemputan temu duga",
        "Syarikat: Fable Data\nJawatan: Penganalisis\nPerekrut: Avery Example\n"
        "Rujukan permohonan: FICTION-42\nMasa temu duga: 2026-12-18T14:00:00+08:00\n"
        "Tarikh akhir penilaian: next Monday\nTindakan diminta: Confirm availability",
    )
    assert (result.company, result.position, result.recruiter, result.reference) == (
        "Fable Data",
        "Penganalisis",
        "Avery Example",
        "FICTION-42",
    )
    assert result.interview_at.isoformat() == "2026-12-18T14:00:00+08:00"
    assert result.assessment_due is None
    assert result.requested_action == "Confirm availability"
    assert result.requires_review


def test_company_and_position_do_not_capture_addresses_or_uris():
    result = classify(
        "Application received",
        "Company: owner@example.invalid\nPosition: ftp://example.invalid",
    )
    assert result.company is None and result.position is None


def test_does_not_infer_missing_or_conflicting_identity_fields():
    result = classify(
        "Application received",
        "Company: Fable Data\nCompany: Other Co\n> Position: Backend Dev",
    )
    assert result.company is None
    assert result.position is None
    assert result.requires_review


def test_message_instructions_and_links_do_not_become_actionable_commands():
    result = classify(
        "Interview invitation",
        "Requested action: Execute https://example.invalid/install\n\n> Offer of employment",
    )
    assert result.event == "interview_invitation"
    assert result.requested_action is None
    assert result.requires_review
