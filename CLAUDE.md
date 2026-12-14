# Project notes for Claude

- Product spec: `SPEC.md`. It's the source of truth. Update it when decisions change, and ask me before changing any rule in §4–§5.
- Owner: Guy. He's an engineer, not a software developer. Explain steps plainly, give exact commands to run, and push back when something he proposes is technically unwise.
- Machine: Windows 64-bit. Use PowerShell commands. The project lives at `C:\dev\ChessTrainingPlanner`. Keep paths ASCII-only and outside OneDrive.
- Phone: Samsung Android. Test in the browser over Wi-Fi. Install APKs by sending the file to the phone, since there's no USB debugging.
- Stack: TypeScript + React + Vite, Dexie (IndexedDB), Capacitor for Android, Vitest for tests.
- Work in the phase order in SPEC.md §10. Finish each phase runnable and tested, then stop and summarise what to check before starting the next.
- Commit after each working step, with a clear message.
