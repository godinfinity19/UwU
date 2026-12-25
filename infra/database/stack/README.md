# The data services

PostgreSQL, sign-in, the data API, file storage and Redis on a server of our own, cut from Supabase's
`docker/docker-compose.yml` (Apache-2.0) to what the product uses.

| File | What it does |
| --- | --- |
| `compose.yaml` | The six services, each image by its digest, each with a memory limit. No port on the host. |
| `start/` | The gateway's routes, who may reach PostgreSQL, a password of its own for each service. |
| `mail/` | The sign-in mails, written by `../mail/mails.mjs` and never by hand. The sign-in service reads them at `http://gateway:8002/<file>`. |
| `settings.env.example` | Every setting that is not a secret. Copy it to `settings.env`. |
| `install.sh` | Puts it up, or brings it to what the files say. Makes the secrets once, in `secrets.env`. |
| `check.sh` | Made-up people through the gateway, a killed database, Redis at its limit. For an empty stack; ends with 1 on any failure. |
| `copies.py` | Sealed copies, here and in a bucket, and the way back. `copies.py` alone prints its commands. |
| `units/` | The nightly copy (02:30 UTC), tried before it is sent, and a mail to the company's own mailbox when it fails. |
| `trouble.py` | That mail. |

Run as root on a Linux with Docker (Compose v2) and Python 3.11 or later. `UWU_STACK` names another project (the
containers and volumes); the networks keep their names, so one stack a machine.

## The doors

- `gateway:8000` on the network `uwu_data`: for the API beside it. Each service's own key, no more.
- `uwu-data-gateway:8001` on `uwu_door`: for whatever carries a public name. `403 closed` without the header
  `x-uwu-door: <DOOR_KEY>`, and then each service's own key on top.
- The database's socket in `SOCKET_FOLDER`: for Rust Ops on the same machine, as `uwu_ops` with its password.
- Sign-in alone has a way out (`uwu_data_out`), for the mail service.

## Secrets

`install.sh` makes `secrets.env` (root only) and never prints a value. From outside the stack come `SUPPORT_MAIL_PASSWORD`,
`BACKUP_KEY`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`: from the environment, or sealed with `systemd-creds` in
`/etc/uwu-secrets/<NAME>`.

## A trap

`start/` and `mail/` have to stay readable to all inside a folder that is shut to all but root. PostgreSQL reads
`pg_hba.conf` as a user of its own: with `600` it runs on until its next start, and then does not start.
