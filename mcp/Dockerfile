FROM golang:1.24-alpine AS builder
WORKDIR /src
RUN apk add --no-cache ca-certificates
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/inventory-mcp ./cmd/inventory-mcp

FROM scratch
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=builder /out/inventory-mcp /inventory-mcp
ENV MCP_TRANSPORT=http \
    MCP_LISTEN_ADDR=:8090 \
    MCP_ENDPOINT_PATH=/mcp \
    MCP_STATELESS=true
EXPOSE 8090
ENTRYPOINT ["/inventory-mcp"]
