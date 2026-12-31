## Summary

-

## Test plan

- [ ] Look at the desktop and mobile screenshots in the PR comment
- [ ] If **`visual / visual-review`** fails for intentional new or changed pages: open the report, then add `visual-accepted` (check clears automatically)
- [ ] `pnpm format:check && pnpm lint && pnpm test && pnpm build`

<!-- Fill every field: keep one value per field and replace each <…>. Keep the marker line. -->
<!-- session-attribution:v1 -->

### Session Attribution

- **session_id:** `<CLAUDE_CODE_SESSION_ID | cursor-bc-id | manual>`
- **agent_tool:** `claude-cloud` | `cursor` | `grok-bot`
- **model_tier:** `claude-frontier` | `flash-haiku`
- **project:** `Tenancy` | `Flags` | `LeaseMate` | `Custom Fields` | `InkAds` | `Platform`
- **area_lock:** `area:<name>`
- **closed_issues:** `#A (<ptsA>pt), #B (<ptsB>pt)`
- **total_points:** `<sum>`
- **merge_conflicts_resolved:** `<0 | integer count of conflict/rebase resolutions>`
- **conflict_turns_est:** `<0 | integer agent turns spent resolving conflicts>`
- **rework_label:** `none` | `rework:decision-change` | `rework:spec-gap` | `rework:ai-defect`
