<p align="center">
  <img src="https://github.com/user-attachments/assets/ab390f07-1ce5-4b79-8418-bddc94bd4c98" alt="Embassy" width="700">
</p>

<br>

Embassy is about building things and collecting memories along the way. make cool software, experiment with hardware, or bring both together, and earn your very own Hack Club passport. collect stamps as you go, each one marking a part of your journey as a maker. you'll also get a Hack Club ID with a personal NFC payload that works with Attend. we'll help cover your hardware costs and reward you for the things you build.

<br>

Embassy is built by [@cloudglides](https://github.com/cloudglides), [@JosTheDude](https://github.com/JosTheDude), [@DragonSenseiGuy](https://github.com/DragonSenseiGuy) and [@nxrmqlly](https://github.com/nxrmqlly), with support from [Hack Club](https://hackclub.com), a global nonprofit connecting high schoolers through coding clubs.

## Running locally

You need [Bun](https://bun.sh) and Docker (or your own PostgreSQL 16).

```sh
cp .env.example .env
# the compose database listens on 127.0.0.1:5566, so point DATABASE_URL at
# postgresql://whoami:changeme@localhost:5566/whoami?schema=public
POSTGRES_PASSWORD=changeme docker compose up -d postgres
bun install
bunx prisma migrate deploy
bun dev
```

Every integration (Slack, Hackatime, Airtable, Sentry and so on) is optional and turns itself off when its variables in `.env` are blank. Sign-in needs a Hack Club Auth client in `AUTH_HCA_CLIENT_ID` and `AUTH_HCA_CLIENT_SECRET`, plus an `AUTH_SECRET` (`openssl rand -base64 32`).

Before opening a pull request:

```sh
bunx tsc --noEmit -p .
bun run lint
bun run test
bun run build
```

## Security

Found a vulnerability? See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
