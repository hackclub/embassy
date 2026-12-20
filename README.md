<p align="center">
  <img src="https://github.com/user-attachments/assets/ab390f07-1ce5-4b79-8418-bddc94bd4c98" alt="Embassy" width="700">
</p>

Embassy is a program run by Hack Club, a nonprofit that helps teenagers learn to build things. Teens aged 13 to 18 make their own projects, like websites, games, or hardware, and publish them online. For every project they finish, they earn stamps, which work like a currency. Stamps can then be spent in the Embassy shop on real prizes, including a Hack Club passport. It's part of Hack Club's "You Ship, We Ship" model, where teens ship a project and Hack Club ships them something back. Everything happens online and it's free to join, so anyone in the age range can take part from wherever they live.

### Local Setup

`bun install` - installs required dependencies

`cp .env.example .env` - make an env

Fill .env with these variables:
 ```
DATABASE_URL="postgresql://whoami:localdevpw@localhost:5566/whoami?schema=public"
POSTGRES_PASSWORD="localdevpw"
REDIS_PASSWORD="localdevpw"
REDIS_URL="redis://:localdevpw@127.0.0.1:6379"
AUTH_URL="http://localhost:3000"
AUTH_SECRET="<openssl rand -base64 32>"
PII_ENCRYPTION_KEY="<openssl rand -base64 32>"
SUPERADMIN_EMAILS="you@yourdomain.com"
ADMIN_BYPASS="true"
ADMIN_BYPASS_ROLE="SUPERADMIN"
```

build the database and redis, apply migrations and run the code:

```
docker compose up -d postgres redis
bunx prisma migrate deploy
bun run seed
bun run dev
```

Built by [@cloudglides](https://github.com/cloudglides), [@JosTheDude](https://github.com/JosTheDude), [@DragonSenseiGuy](https://github.com/DragonSenseiGuy) and [@nxrmqlly](https://github.com/nxrmqlly), with support from [Hack Club](https://hackclub.com), a global nonprofit connecting high schoolers through coding clubs.
