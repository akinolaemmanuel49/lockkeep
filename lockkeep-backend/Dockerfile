# Build either service from the same module:
#   docker build -f Dockerfile --build-arg SERVICE=personal-api -t lockkeep/personal-api .
#   docker build -f Dockerfile --build-arg SERVICE=org-api      -t lockkeep/org-api      .
FROM golang:1.25-alpine AS builder
WORKDIR /src

COPY go.mod go.sum ./
RUN go mod download

COPY . .

ARG SERVICE=personal-api
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/api ./cmd/${SERVICE}

FROM alpine:3.21
RUN apk add --no-cache ca-certificates \
  && addgroup -S lockkeep \
  && adduser -S -G lockkeep lockkeep
WORKDIR /app
COPY --from=builder /out/api ./api
RUN chown -R lockkeep:lockkeep /app
USER lockkeep

# Both services default to 8000; compose maps them to different host ports.
EXPOSE 8000
CMD ["./api"]
