# Autonomous Timetable Agent — implementation stages

This draft implements baseline-aware bounded heuristic search and automatic re-run after a confirmed supported command. It does not claim a globally minimal change count. Hard constraints and completion rank before retained lesson placements; baseline entries are preferences, not locks. Explicit locks from the same week remain hard. A previous stored solution can serve as the baseline. Existing audit and export gates are retained.

Remaining acceptance work:
- Import an arbitrary prior timetable (Excel grid, DOCX, PDF/image OCR) with stable identity matching, explicit ambiguity and provenance review; derive observed weekly load but do not invent official assignments.
- Multi-turn Vietnamese constraint interview with typed commands, hard/soft priorities, scope and confirmation. Unsupported requests must not change the scenario. Distinguish recurring from one-week rules.
- Activate authenticated CP-SAT service, use lexicographic feasibility then minimum changed placements then other soft constraints. Return FEASIBLE/OPTIMAL/INFEASIBLE/UNKNOWN and explain conflicting constraints without silently relaxing hard rules.
- Record baseline retention, additions/removals, changed teachers/rooms separately and export an audit/change log. Verify every locked placement independently.
- Gate production deployment on regression tests for existing features, real school fixtures, conflicting input and permission isolation. Do not change exam module.
