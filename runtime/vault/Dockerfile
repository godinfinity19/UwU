# Vault Runtime: the functions a customer's server may call. Built from the workspace (`runtime/`), for both modes: beside
# the engine of a server we manage, and on a server that is all the customer's own. Bases are pinned by digest.
ARG BUILD=rust:1.97-bookworm@sha256:0e2bcaef56d041a486784e54104a81aebe0da44bd03019bd70bc0401e42e4a97
ARG RUN=gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f

FROM ${BUILD} AS build
WORKDIR /src
COPY . .
# a build behind a proxy that signs with its own authority hands that certificate over as the secret `ca`
RUN --mount=type=secret,id=ca,required=false \
    if [ -f /run/secrets/ca ]; then export CARGO_HTTP_CAINFO=/run/secrets/ca; fi; \
    cargo build --release --locked --package uwu-vault --bin uwu-vault

# No shell, no package manager: the TLS library and the roots of trust, and the program.
FROM ${RUN}
COPY --from=build /src/target/release/uwu-vault /usr/local/bin/uwu-vault
# its own user, which owns nothing in the image
USER 10002:10002
ENV UWU_VAULT_BIND=0.0.0.0:8090
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD ["/usr/local/bin/uwu-vault", "--health"]
ENTRYPOINT ["/usr/local/bin/uwu-vault"]
