#!/usr/bin/env python3
"""Tester for dok-skjema-render.py (#2968). Bare stdlib, fixtures står her.

Kjør: python3 -m unittest discover -s .github/scripts -p 'test_dok_skjema_render.py' -v
"""
import importlib.util
import os
import unittest

_HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location(
    "dok_skjema_render", os.path.join(_HERE, "dok-skjema-render.py")
)
render = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(render)


def snapshot(checks=None, with_checks=True):
    snap = {
        "rls": [
            {"tbl": "games", "rls": True, "policies": 3},
            {"tbl": "scores", "rls": True, "policies": 2},
            {"tbl": "audit_log", "rls": True, "policies": 0},
            {"tbl": "open_table", "rls": False, "policies": 1},
        ],
        "checks_total": 3,
        "checks_by_tbl": {"games": 2, "scores": 1},
        "triggers": [
            {"tbl": "games", "name": "games_touch"},
            {"tbl": "games", "name": "games_audit"},
            {"tbl": "scores", "name": "scores_touch"},
        ],
        "secdef": ["rls_auto_enable", "anonymize_user"],
    }
    if with_checks:
        snap["checks"] = checks if checks is not None else [
            {"tbl": "games", "name": "games_status_check", "def": "aaa"},
            {"tbl": "games", "name": "games_holes_check", "def": "bbb"},
            {"tbl": "scores", "name": "scores_strokes_check", "def": "ccc"},
        ]
    return snap


# Utdata fra render_section FØR #2968 for snapshot() uten «checks» (fanget fra
# den gamle koden). Samme prod-input skal gi byte-lik seksjon etter endringen.
GOLDEN_SECTION = """<!-- GENERERT-SEKSJON-START — ikke rediger for hånd. Regenereres av dok-avstemmeren
     (docs/loops/dok-avstemmeren.md, steg 1) fra prod via den kanoniske spørringen. -->

## Generert snapshot — RLS / CHECK / triggere / SECURITY DEFINER

**Kilde: prod (`glofubopddkjhymcbaph`), målt 2026-11-29.** Staging matcher prod på alt under.

**Totaler:** 4 tabeller · 3 CHECK-constraints · 3 triggere · 2 SECURITY DEFINER-funksjoner.

### RLS og policy-antall per tabell (3 av 4 har RLS på)

| Tabell | Policies |
|---|---|
| audit_log | 0 ⛔ |
| games | 3 |
| open_table | 1 ⚠️ RLS AV |
| scores | 2 |

⛔ = RLS på uten policies → deny-all for anon/authenticated; kun service-role
når tabellen (bevisst lockdown for admin-/agent-tabeller). ⚠️ RLS AV = RLS ikke
aktivert (skal aldri skje på public-tabeller — undersøkes umiddelbart).

### CHECK-constraints per tabell (3 totalt)

games 2 · scores 1

Fulle definisjoner: kjør den kanoniske spørringen (docs/loops/dok-avstemmeren.md).

### Triggere (3, ingen interne)

- `games`: games_audit, games_touch
- `scores`: scores_touch

### SECURITY DEFINER-funksjoner (2)

anonymize_user · rls_auto_enable

<!-- GENERERT-SEKSJON-SLUTT -->
"""


class DiffChecks(unittest.TestCase):
    def test_identical_snapshots_give_no_diffs(self):
        diffs, rls_auto = render.diff_prod_staging(snapshot(), snapshot())
        self.assertEqual(diffs, [])
        self.assertFalse(rls_auto)

    def test_same_total_one_rule_with_different_definition(self):
        prod = snapshot([{"tbl": "notifications", "name": "notifications_kind_check", "def": "old"}])
        stg = snapshot([{"tbl": "notifications", "name": "notifications_kind_check", "def": "new"}])
        prod["checks_total"] = stg["checks_total"] = 1
        diffs, _ = render.diff_prod_staging(prod, stg)
        self.assertEqual(diffs, ["CHECK ulik definisjon: notifications.notifications_kind_check"])

    def test_rule_only_in_staging(self):
        stg = snapshot()
        stg["checks"].append(
            {"tbl": "tournaments", "name": "tournaments_win_points_one_decimal", "def": "ddd"}
        )
        stg["checks_total"] = 4
        diffs, _ = render.diff_prod_staging(snapshot(), stg)
        self.assertEqual(diffs, ["CHECK kun i staging: tournaments.tournaments_win_points_one_decimal"])

    def test_rule_only_in_prod(self):
        prod = snapshot()
        prod["checks"].append({"tbl": "games", "name": "games_extra_check", "def": "eee"})
        prod["checks_total"] = 4
        diffs, _ = render.diff_prod_staging(prod, snapshot())
        self.assertEqual(diffs, ["CHECK kun i prod: games.games_extra_check"])

    def test_swapped_rule_with_equal_total_is_reported(self):
        prod = snapshot()
        stg = snapshot()
        stg["checks"][2] = {"tbl": "scores", "name": "scores_other_check", "def": "ccc"}
        diffs, _ = render.diff_prod_staging(prod, stg)
        self.assertEqual(
            diffs,
            [
                "CHECK kun i prod: scores.scores_strokes_check",
                "CHECK kun i staging: scores.scores_other_check",
            ],
        )

    def test_missing_checks_falls_back_to_total_when_totals_differ(self):
        prod = snapshot(with_checks=False)
        stg = snapshot(with_checks=False)
        stg["checks_total"] = 5
        diffs, _ = render.diff_prod_staging(prod, stg)
        self.assertEqual(diffs, ["CHECK-total: prod 3 vs staging 5"])

    def test_checks_missing_on_one_side_only_falls_back_to_total(self):
        stg = snapshot()
        stg["checks_total"] = 4
        diffs, _ = render.diff_prod_staging(snapshot(with_checks=False), stg)
        self.assertEqual(diffs, ["CHECK-total: prod 3 vs staging 4"])

    def test_missing_checks_with_equal_totals_gives_no_diff(self):
        diffs, _ = render.diff_prod_staging(snapshot(with_checks=False), snapshot(with_checks=False))
        self.assertEqual(diffs, [])

    def test_empty_checks_list_counts_as_present(self):
        # json_agg gir null (ikke []) når ingen rader; null betyr «ingen regler», ikke «mangler».
        prod = snapshot(with_checks=False)
        prod["checks"] = None
        prod["checks_total"] = 0
        stg = snapshot()
        diffs, _ = render.diff_prod_staging(prod, stg)
        self.assertEqual(
            diffs,
            [
                "CHECK kun i staging: games.games_holes_check",
                "CHECK kun i staging: games.games_status_check",
                "CHECK kun i staging: scores.scores_strokes_check",
            ],
        )


class RenderSection(unittest.TestCase):
    def test_checks_field_does_not_change_the_section(self):
        without = render.render_section(snapshot(with_checks=False), "2026-11-29", [], True)
        with_checks = render.render_section(snapshot(), "2026-11-29", [], True)
        self.assertEqual(without, with_checks)

    def test_section_is_byte_identical_to_the_pre_change_output(self):
        out = render.render_section(snapshot(with_checks=False), "2026-11-29", [], False)
        self.assertEqual(out, GOLDEN_SECTION)


if __name__ == "__main__":
    unittest.main()
