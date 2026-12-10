# Track: Settings, Three Difficulty Presets, and Solo Pause

- **ID:** 20261209-settings-presets-solo-pause
- **Type / Priority:** feature / medium (roadmap RM-17)
- **Branch:** feat/20261209-settings-presets-solo-pause (base: main @ 257069e)
- **Spec:** [spec.md](./spec.md)
- **Plan:** [plan.md](./plan.md)
- **Metadata:** [metadata.json](./metadata.json)

Completes the remaining M3 player-facing layer: Ember/Blaze/Inferno presets
chosen at room creation (GDD §14.3, Blaze tuning unchanged), server-
authoritative solo pause with an Esc menu shell (D72), and the §22 settings
floor — volume, shake slider, UI scale, high-contrast outlines, full key
remapping — in a forgiving localStorage store. Damage-numbers renderer, D80
hints, run-record persistence (RM-19), host migration (RM-23), and balance
retuning (RM-7) are explicitly out of scope.
