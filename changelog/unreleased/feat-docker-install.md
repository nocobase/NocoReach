## Install with Docker in one command

- `curl -fsSL https://raw.githubusercontent.com/nocobase/NocoReach/main/scripts/get-nocoreach/install.sh | sh` runs NocoReach with PostgreSQL 16 in Docker, keeping its settings, data and backups in `~/.nocoreach`. It generates the passwords, writes the configuration once and shows the address, account and password when it finishes.
- `--sample-data` loads the demo projects on the first start, `--lang zh-CN` makes the installer and NocoReach Simplified Chinese, and `--mirror registry.cn-shanghai.aliyuncs.com` pulls the images from the mainland China copies. `--help` lists the other options.
- Running the command again moves to the latest release and backs up the data first. Docker's own progress shows while an image downloads. When port 13000 is taken, a first installation uses the next free port; a port chosen with `--port` is never changed, and the installer stops and suggests a free one instead.
- The README shows both commands in every language. Pull requests that change the image or the installer build the image and install it on the runner. Releases print the command that publishes the public image to Docker Hub from nocobase/nocobase.
