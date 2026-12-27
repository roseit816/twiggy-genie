# Twiggy Genie (core)

Needs Node 24+.

    npm install
    npm test
    npm start

## Get a test token

    curl -X POST localhost:3000/api/eval/token -H 'content-type: application/json' \
      -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'

## Connect with MCP Inspector

    npx @modelcontextprotocol/inspector

Transport: Streamable HTTP. URL: http://localhost:3000/mcp. Header: `Authorization: Bearer <token>`.

## Assumptions
- Address coordinates are the average of the city's restaurants; travel speed is 20 km/h.
- `is_open` is enforced; `open_hours` is not.
- `add_to_cart` sets the quantity. One restaurant per cart.
- A confirmation id proves a preview happened, not that a human agreed.
