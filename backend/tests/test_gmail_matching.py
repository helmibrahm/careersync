from importlib import import_module
from uuid import UUID


def test_roles_at_same_company_require_role_or_corroborated_identity():
    m = import_module("careersync.gmail_matching")
    first, second = UUID(int=1), UUID(int=2)
    rows = [
        m.Candidate(first, "Fable Data", "Designer"),
        m.Candidate(second, "Fable Data", "Engineer"),
    ]
    assert m.suggest(rows, company="Fable Data") is None
    assert m.suggest(rows, company=" Fable DATA ", position="Engineer") == second
    assert m.suggest(rows, company="Fable Data", position="Lead Engineer") is None
    assert (
        m.suggest(
            rows + [m.Candidate(UUID(int=3), "Fable Data", "Engineer")],
            company="Fable Data",
            position="Engineer",
        )
        is None
    )


def test_trusted_thread_and_reference_must_not_contradict_each_other():
    m = import_module("careersync.gmail_matching")
    first, second = UUID(int=1), UUID(int=2)
    rows = [
        m.Candidate(first, "Fable Data", "Designer"),
        m.Candidate(second, "Fable Data", "Engineer"),
    ]
    assert m.suggest(rows, thread_candidates={second}) == second
    assert m.suggest(rows, thread_candidates={first, second}) is None
    assert (
        m.suggest(rows, thread_candidates={first, second}, reference_candidates={first})
        == first
    )
    assert (
        m.suggest(rows, thread_candidates={first}, reference_candidates={second})
        is None
    )
    assert (
        m.suggest(
            rows, company="Fable Data", position="Engineer", thread_candidates={first}
        )
        is None
    )
    assert m.suggest(rows, thread_candidates={UUID(int=7)}) is None
