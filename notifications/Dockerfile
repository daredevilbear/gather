FROM python:3.13-alpine
ARG VERSION=1.1.10
ARG REVISION=unknown
ARG BUILDTIME
LABEL org.opencontainers.image.title="Gather notifications"
LABEL org.opencontainers.image.source="https://github.com/daredevilbear/gather"
LABEL org.opencontainers.image.documentation="https://gather.daredevilbear.dev/gather/notifications/"
LABEL org.opencontainers.image.licenses="GPL-3.0"
LABEL org.opencontainers.image.version=$VERSION
LABEL org.opencontainers.image.revision=$REVISION
LABEL org.opencontainers.image.created=$BUILDTIME
RUN apk upgrade --no-cache && apk add --no-cache tzdata
# Runtime dependencies remain installed; pip and its bundled libraries are build tools.
RUN pip install --no-cache-dir pywebpush==2.0.3 \
    && python -m pip uninstall --yes pip \
    && rm -rf /usr/local/lib/python3.13/ensurepip
WORKDIR /app
COPY server.py sw.js vault_loader.py alert_rules.py ./
COPY LICENSE NOTICE VERSION /usr/share/gather/
ENV GATHER_VERSION=$VERSION GATHER_REVISION=$REVISION
RUN cp /usr/share/gather/VERSION /app/SOURCE_VERSION
USER 1001:1001
CMD ["python", "-B", "server.py"]
