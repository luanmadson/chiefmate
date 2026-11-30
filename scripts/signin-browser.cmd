@echo off
rem Chiefmate's BROWSER for Claude Code's sign-in (src/signin.mjs). Claude Code calls it with the page's address as its
rem only argument, quoted, and it hands it on to "cli.mjs signin-browser", which opens it in a private window only.
rem The argument is passed on as it came, quoted, so an address with ampersands or percent signs reaches Node.js whole.
if "%CHIEFMATE_NODE%"=="" exit /b 1
"%CHIEFMATE_NODE%" "%~dp0..\src\cli.mjs" signin-browser %1
