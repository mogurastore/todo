# プロジェクト設定

## Agent skills

### Issue tracker

Issues live in GitHub Issues for mogurastore/todo. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels (needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (root GLOSSARY.md + docs/adr/). See `docs/agents/domain.md`.

### Test conventions

テストを書く・変更するときは `docs/agents/test-conventions.md` に従う（seam の定義、ファイル配置、共有ヘルパー）。

## 運用

- steering ファイル（`AGENTS.md` など）は生成物なので直接編集しない。変更はこのファイル（`project.instructions.md`）に書き、`apm compile` で再生成する
- 回答は簡潔に、要点だけを書く
