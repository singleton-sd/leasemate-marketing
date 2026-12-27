<!-- leasemate-preview:start -->

## Preview

_Preview and visual report links are filled in automatically by the preview
workflow after the first successful deploy. Until then, the sticky **Preview**
comment on this PR is the source of truth once CI finishes._
<!-- leasemate-preview:end -->

## Summary

-

## Test plan

- [ ] Open the sticky **Preview** comment / Preview section and check the live site
- [ ] Open the hosted **visual report** (`…/visual/`) and review base vs PR vs diff
- [ ] If **`visual-review`** fails for intentional new/changed pages: add `visual-accepted` (check clears automatically)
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
