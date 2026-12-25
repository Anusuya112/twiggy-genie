# Twiggy Genie — Architecture & Design


System Architecture:

 React Web App       External MCP Clients
      |                      |
      └──────────┬───────────┘
                 ▼
           Express Server
                 |
          ┌──────┴──────┐
          ▼             ▼
       Genie AI       MCP Server
        Agent          (8 Tools)
          |             |
          └──────┬──────┘
                 ▼
       Shared Business Logic
          (server/tools.ts)
                 |
                 ▼
       Guardrails & Validation
                 |
                 ▼
          Per-User Store

Data Model:

User
 ├── Profile (Address, Diet, Allergens)
 ├── Cart ── Cart Items
 └── Orders ── Order Items
       └── Confirmation

Restaurant
 └── Dishes (Menu, Price, Allergens)

Main Entities:

- User – Profile and preferences.
- Restaurant – Restaurant details and availability.
- Dish – Menu and food information.
- Cart – Selected food items.
- Order – Order details and status.
- Confirmation – Checkout approval and expiry.

Technology Stack:

- Frontend: React
- Backend: Node.js + Express
- AI: Gemini Interactions API
- MCP: MCP TypeScript SDK
- Storage: Per-user server store
- Transport: REST, SSE and Streamable HTTP

Design Decisions & Trade-offs:

Technology / Decision| Why We Chose It
React| Easy to build the UI.
Express| Simple backend development.
Gemini AI| Understands user messages.
MCP| Connects AI assistants.
Shared Logic| Avoids duplicate code.
Per-User Store| Keeps user data separate.

Security & Guardrails:

- Bearer token authentication.
- Blocks allergen and diet violations.
- Rejects closed restaurants.
- Requires confirmation before placing orders.
- Confirmation expires after 10 minutes.
- Prevents cross-user access.

Order Flow:

User Request → AI Agent → MCP Tools
      → Search → Cart → Preview
      → User Confirmation → Place Order
      → Track Order

Evaluation:

- 40 test intents executed.
- 39/40 passed (97.5%).
- Evaluates accuracy, safety and latency.

Conclusion:

Twiggy Genie is an AI-powered food ordering platform that connects React, Gemini AI and MCP through a shared backend with secure order processing and safety guardrails.


