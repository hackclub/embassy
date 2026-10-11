{
  description = "Hack Club Passport / Embassy - Nix flake for development";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = {
    self,
    nixpkgs,
    flake-utils,
  }:
    flake-utils.lib.eachDefaultSystem (
      system: let
        pkgs = nixpkgs.legacyPackages.${system};
        # Prisma engines from nixpkgs
        prismaEngines = pkgs.prisma-engines;
        # Bun for JavaScript runtime
        bun = pkgs.bun;
        # Node.js for Next.js
        nodejs = pkgs.nodejs_22;
        # PostgreSQL for database
        postgresql = pkgs.postgresql_16;
        # Redis for caching/sessions
        redis = pkgs.redis;
        # OpenSSL for Prisma
        openssl = pkgs.openssl;
        # Tools for development
        git = pkgs.git;
        curl = pkgs.curl;
        jq = pkgs.jq;
      in {
        devShells.default = pkgs.mkShell {
          packages = with pkgs; [
            bun
            nodejs_22
            prismaEngines
            postgresql
            redis
            openssl
            git
            curl
            jq
            cargo
            rustup
            # Prisma CLI
            pkgs.prisma
          ];

          shellHook = ''
            export PKG_CONFIG_PATH="${pkgs.openssl.dev}/lib/pkgconfig"
            export PRISMA_SCHEMA_ENGINE_BINARY="${prismaEngines}/bin/schema-engine"
            export PRISMA_QUERY_ENGINE_BINARY="${prismaEngines}/bin/query-engine"
            export PRISMA_MIGRATION_ENGINE_BINARY="${prismaEngines}/bin/migration-engine"
            export PRISMA_INTROSPECTION_ENGINE_BINARY="${prismaEngines}/bin/introspection-engine"
            export PRISMA_FMT_BINARY="${prismaEngines}/bin/prisma-fmt"

            # Allow Prisma to download missing engines if needed
            export PRISMA_ENGINES_MIRROR="https://binaries.prisma.sh/all_commits"
            export PRISMA_CLIENT_ENGINE_TYPE="binary"

            # Database configuration
            export DATABASE_URL="postgresql://whoami:whoami@localhost:5566/whoami?schema=public"

            # Belt-and-braces: `npx` will silently download and execute an
            # arbitrary package from the registry if it is asked for something
            # not in node_modules. Every alias below uses bun/bunx against a
            # declared dependency, so nothing here should ever need npx — this
            # makes an accidental npx invocation fail loudly instead of
            # fetching unpinned third-party code and running it.
            export npm_config_yes=false

            # Prisma CLI shortcuts.
            # bunx resolves from ./node_modules/.bin first (prisma and typescript
            # are declared dependencies), so these run the lockfile-pinned
            # version. The previous `npx ...` forms could reach the registry and
            # execute a freshly-downloaded package instead.
            alias db:push="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma db push"
            alias db:migrate="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma migrate dev"
            alias db:migrate:deploy="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma migrate deploy"
            alias db:studio="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma studio"
            alias db:generate="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma generate"
            alias db:reset="PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 bunx prisma migrate reset --force"
            # Was `npx tsx prisma/seed.ts`: npx would fetch an UNPINNED tsx from
            # the registry on first use and execute it, bypassing bun.lock
            # entirely. Bun runs the TypeScript seed natively and the file is
            # already a declared script in package.json, so use that instead.
            alias db:seed="bun run seed"

            # Development helpers
            alias dev="bun run dev"
            alias build="bun run build"
            alias test="bun test"
            alias lint="bun run lint"
            alias typecheck="bunx tsc --noEmit"
          '';
        };

        # Docker image build
        dockerImage = pkgs.dockerTools.buildLayeredImage {
          name = "whoami";
          tag = "latest";
          contents = with pkgs; [
            bun
            nodejs_22
            openssl
            ca-certificates
            libc6-compat
          ];
          config = {
            Cmd = ["bun" "server.js"];
            WorkingDir = "/app";
            ExposedPorts = {"3000" = {};};
            Env = [
              "NODE_ENV=production"
              "PORT=3000"
              "HOSTNAME=0.0.0.0"
            ];
            User = "1001";
            Volumes = {
              "/app/prisma" = {};
            };
          };
        };

        # Default package for nix build
        default = pkgs.stdenv.mkDerivation {
          pname = "whoami";
          version = "0.1.0";
          src = self;
          nativeBuildInputs = with pkgs; [bun];
          buildPhase = ''
            bun run build
          '';
          installPhase = ''
            mkdir -p $out
            cp -r .next/standalone/* $out/
            cp -r .next/static $out/.next/static
            cp -r public $out/
            cp -r prisma $out/
          '';
        };
      }
    );
}
