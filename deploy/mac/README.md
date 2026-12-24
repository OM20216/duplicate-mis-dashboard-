# Running the dashboard on the office Mac, 24/7

`install.sh` sets up PHP, Node.js and the Caddy web server as background services.
They start when the Mac starts (nobody has to log in), restart after a crash, and
run the scheduled jobs every minute.

## Before you start

- [Homebrew](https://brew.sh) is installed.
- The database server allows this Mac's internet IP address.
- `workflow-engine/config.local.php` is copied from the old PC (it is not in Git). Keep it private: it holds the database password.
- If FileVault is on, someone has to unlock the Mac after a restart or power cut.
- Give the Mac a fixed name: System Settings > General > Sharing > Local hostname.

## Install or update

From the project folder, as your normal user:

    bash deploy/mac/install.sh

The address is `https://<mac-local-hostname>.local/`. To use another name that
your office network resolves to the Mac: `bash deploy/mac/install.sh mis.example.in`.
Run the same command again after every code update. Settings and sessions are kept.

## Then, once

1. **Azure sign-in.** Azure Portal > App registrations > `b8cda595-fd20-4d3c-a0e4-9cdf62af2028`
   > Authentication > Single-page application. Add these with your address:
   - `https://<address>/`
   - `https://<address>/index.html`
   - `https://<address>/admin.html`
   - `https://<address>/process.html`
   - `https://<address>/tracker-form.html`
2. **Certificate.** Install `/opt/mis-dashboard/run/mis-dashboard-certificate.crt` on each office PC,
   otherwise browsers show a security warning. Windows: double-click > Install Certificate >
   Local Machine > Trusted Root Certification Authorities. Only share this `.crt` file, never the
   rest of the `run/caddy` folder.
3. **Old PC.** Disable the `MIS Workflow Scheduler` task in Windows Task Scheduler.

Do not forward router ports to this Mac; the dashboard is meant for the office network only.

## People

Edit `workflow-engine/access.php` and run `install.sh` again. Any company Microsoft account can
use the tracker form; only people listed there can open the dashboard.

## Checking and fixing

| What | Command |
|---|---|
| Is it running? | `curl http://127.0.0.1:8081/api/health` |
| Service status | `sudo launchctl print system/in.openmind.mis.web` (also `.php`, `.scheduler`) |
| Restart | `sudo launchctl kickstart -k system/in.openmind.mis.php` (also `.web`) |
| Logs | `/opt/mis-dashboard/run/*.log` |
| Scheduled job results | `/opt/mis-dashboard/workflow-engine/storage_schedule.json` |
