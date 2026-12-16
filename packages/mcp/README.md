# Masdika Cloud MCP (`@masdika/mcp`)

Official Model Context Protocol (MCP) server for **Masdika Cloud**. Connect AI assistants (**Cursor, Claude Desktop, Windsurf, Antigravity, Claude Code CLI**) to your Masdika Cloud infrastructure via natural language.

---

### Quick Start

**1. Generate Your MCP Key**
1. Open [masdika.id/dashboard/mcp](https://www.masdika.id/dashboard/mcp).
2. Click **Generate MCP Key** (1 active key per account).
3. Copy your `masdika_...` key and keep it private.

---

### Client Configuration

**Cursor IDE** â€” `~/.cursor/mcp.json` *(Settings â†’ Features â†’ MCP â†’ Add New MCP Server)*

```json
{
  "mcpServers": {
    "masdika": {
      "command": "npx",
      "args": ["-y", "@masdika/mcp"],
      "env": { "MASDIKA_API_KEY": "masdika_YOUR_API_KEY" }
    }
  }
}
```

**Claude Desktop** â€” `claude_desktop_config.json` *(macOS: `~/Library/Application Support/Claude/`, Windows: `%APPDATA%\Claude\`)*

```json
{
  "mcpServers": {
    "masdika": {
      "command": "npx",
      "args": ["-y", "@masdika/mcp"],
      "env": { "MASDIKA_API_KEY": "masdika_YOUR_API_KEY" }
    }
  }
}
```

**Windsurf IDE** â€” `~/.codeium/windsurf/mcp_config.json`

```json
{
  "mcpServers": {
    "masdika": {
      "command": "npx",
      "args": ["-y", "@masdika/mcp"],
      "env": { "MASDIKA_API_KEY": "masdika_YOUR_API_KEY" }
    }
  }
}
```

**Antigravity / Gemini CLI** â€” `antigravity.mcp.json`

```json
{
  "mcpServers": {
    "masdika": {
      "command": "npx",
      "args": ["-y", "@masdika/mcp"],
      "env": { "MASDIKA_API_KEY": "masdika_YOUR_API_KEY" }
    }
  }
}
```

**Claude Code CLI**
```bash
export MASDIKA_API_KEY="masdika_YOUR_API_KEY"
claude mcp add masdika -- npx -y @masdika/mcp
```

---

### Available Tools (78 Tools)

#### 1. Billing & Account (6)
| Tool | Description |
| :--- | :--- |
| `masdika_get_account` | Check profile, main wallet balance (Rupiah), AI Gateway balance, and active service counts. |
| `masdika_create_topup` | Generate instant wallet top-up invoice via QRIS or Bank Virtual Account (BCA, Mandiri, BRI, BNI). |
| `masdika_check_invoice` | Check payment status (PAID, PENDING, EXPIRED) and details of an invoice by invoice number. |
| `masdika_list_invoices` | List recent invoices with total amounts, payment methods, and timestamps. |
| `masdika_check_voucher` | Validate a promotional voucher or AI Credit bonus voucher code (including duration type). |
| `masdika_transfer_balance` | Transfer uncommitted wallet balance to another Masdika customer account (free, commitment-protected). |

#### 2. Cloud VPS (10)
| Tool | Description |
| :--- | :--- |
| `masdika_list_vps` | List all Cloud VPS instances including status, public IP address, CPU, RAM, Disk, and hourly rate. |
| `masdika_control_vps` | Start, stop, reboot, or query live power status of a Cloud VPS instance. |
| `masdika_get_vps_metrics` | Get real-time CPU, RAM, Disk, and Network I/O performance metrics for a Cloud VPS. |
| `masdika_upgrade_vps` | Scale up CPU cores, RAM, or SSD storage on an active Cloud VPS instance. |
| `masdika_reinstall_vps` | Reinstall clean OS image on a Cloud VPS (Ubuntu, Debian, Rocky Linux, Windows Server). |
| `masdika_create_vps_snapshot` | Take a point-in-time snapshot backup of a Cloud VPS before making changes. |
| `masdika_list_vps_snapshots` | List all existing snapshots and rollback points created for a Cloud VPS. |
| `masdika_reset_vps_password` | Reset the root/administrator password for a Cloud VPS instance. |
| `masdika_list_vps_firewall` | List all active Proxmox firewall rules (inbound/outbound) configured on a Cloud VPS. |
| `masdika_add_vps_firewall` | Add a new inbound or outbound firewall rule (`ACCEPT`, `DROP`, `REJECT`) to a Cloud VPS. |

#### 3. Managed Database (5)
| Tool | Description |
| :--- | :--- |
| `masdika_list_databases` | List all Managed Databases (PostgreSQL, MySQL, MariaDB, Redis, MongoDB) and endpoints. |
| `masdika_create_database` | Provision a new Managed Database on the Masdika Kubernetes cluster and return credentials. |
| `masdika_control_database` | Start, stop, or restart a Managed Database instance. |
| `masdika_get_database_connection` | Retrieve connection URI, host, port, username, and password for a Managed Database. |
| `masdika_delete_database` | Permanently deprovision and delete a Managed Database instance. |

#### 4. Managed Applications (5)
| Tool | Description |
| :--- | :--- |
| `masdika_list_apps` | List all Managed Applications (OmniRoute, n8n, 9Router, OpenClaw, Hermes Agent, OpenCode, WordPress). |
| `masdika_deploy_app` | Deploy a Managed Application in seconds with automated HTTPS subdomain provisioning. |
| `masdika_control_app` | Start, stop, or restart a Managed Application container. |
| `masdika_get_app_logs` | Fetch live stdout/stderr Kubernetes pod logs from a running Managed Application. |
| `masdika_delete_app` | Terminate and delete a Managed Application instance. |

#### 5. Storage & File CDN (7)
| Tool | Description |
| :--- | :--- |
| `masdika_upload_cdn` | Upload files, scripts, or images directly to Masdika File CDN and get a public delivery URL. |
| `masdika_list_cdn_files` | List recent files and media uploaded to Masdika File CDN with download URLs and sizes. |
| `masdika_delete_cdn_file` | Delete a previously uploaded file from Masdika File CDN by token. |
| `masdika_list_storage` | List S3-compatible Object Storage services, buckets, and endpoints. |
| `masdika_create_bucket` | Create a new private or public S3-compatible Object Storage bucket. |
| `masdika_create_s3_key` | Generate S3 API credentials (`Access Key ID` and `Secret Access Key`) for AWS CLI or rclone. |
| `masdika_list_s3_keys` | List active S3 Object Storage API access keys and permissions. |

#### 6. AI Token Gateway (5)
| Tool | Description |
| :--- | :--- |
| `masdika_list_ai_models` | List all active AI & LLM models (DeepSeek, Qwen, Gemini, Claude, Llama) with token pricing. |
| `masdika_create_ai_key` | Generate a new Masdika AI Gateway API Key (`masdika_ai_...`) for OpenAI/Anthropic compatible SDKs. |
| `masdika_list_ai_keys` | List all generated Masdika AI Gateway API Keys on your account. |
| `masdika_revoke_ai_key` | Revoke and permanently delete an AI Gateway API Key by ID. |
| `masdika_topup_ai_balance` | Transfer uncommitted balance from your main Masdika Wallet into your AI Gateway balance (supports optional AI bonus voucher). |

#### 7. Network & Security (5)
| Tool | Description |
| :--- | :--- |
| `masdika_list_ssh_keys` | List all registered SSH public keys used for passwordless Cloud VPS authentication. |
| `masdika_create_ssh_key` | Add a new SSH public key to your Masdika account. |
| `masdika_delete_ssh_key` | Remove a registered SSH public key from your account by ID. |
| `masdika_list_reserved_ips` | List Elastic Static Reserved IP addresses and see their VPS attachments. |
| `masdika_list_cloudflared_tunnels` | List all Cloudflare Tunnels configured in your account with Tunnel IDs. |

#### 8. Support & Tickets (3)
| Tool | Description |
| :--- | :--- |
| `masdika_list_tickets` | List recent support tickets and inquiries with status and priority. |
| `masdika_create_ticket` | Open a new support ticket with Masdika Cloud technical or billing engineers. |
| `masdika_reply_ticket` | Send a reply or follow-up message to an open support ticket. |

#### 9. Email & SMTP Relay (5)
| Tool | Description |
| :--- | :--- |
| `masdika_list_email_services` | List all active Email & SMTP Relay services, configured domains, mailboxes, and SMTP/IMAP hosts. |
| `masdika_create_email_mailbox` | Create a new mailbox under an Email & SMTP Relay service (quota auto-allocated from your plan). |
| `masdika_delete_email_mailbox` | Permanently delete a mailbox from an Email & SMTP Relay service. |
| `masdika_send_email` | Send a transactional email via Masdika Email & SMTP Relay from one of your active mailboxes. |
| `masdika_get_email_delivery_logs` | Fetch recent SMTP delivery, bounce, and deferral logs for an Email & SMTP Relay service. |

#### 10. WhatsApp OTP Gateway (15)
| Tool | Description |
| :--- | :--- |
| `masdika_list_whatsapp_plans` | List all 8 official WhatsApp OTP Gateway tiers (WA Nano to WA Enterprise) with PAYG & monthly rates. |
| `masdika_list_whatsapp_services` | List all active WhatsApp OTP Gateway instances, daily quota usage, OTP Studio defaults, and paired devices. |
| `masdika_create_whatsapp_service` | Deploy and provision a new WhatsApp OTP Gateway (`PAYG` or `MONTHLY`). |
| `masdika_upgrade_whatsapp_service` | Upgrade or resize an active WhatsApp OTP Gateway tier with zero data loss. |
| `masdika_delete_whatsapp_service` | Terminate a WhatsApp OTP Gateway and disconnect all paired devices. |
| `masdika_update_whatsapp_studio` | Update Branded OTP Studio defaults (brand name, footer text, copy label, and banner image). |
| `masdika_manage_whatsapp_session` | Create/pair (QR or 8-digit code), check status, reconnect, resume, logout, delete, or configure webhooks/typing. |
| `masdika_send_whatsapp_otp` | Send a branded WhatsApp OTP code with optional default/custom banner and typing simulation. |
| `masdika_send_whatsapp_message` | Send a custom text, media/PDF, GPS location, or contact vCard message. |
| `masdika_send_whatsapp_bulk` | Queue a bulk WhatsApp broadcast (up to 250 recipients) with anti-ban jitter. |
| `masdika_check_whatsapp_numbers` | Verify whether up to 100 phone numbers are registered on WhatsApp before sending. |
| `masdika_list_whatsapp_groups` | List joined WhatsApp groups with their Group JIDs (`@g.us`) and names. |
| `masdika_get_whatsapp_logs` | Fetch recent WhatsApp OTP & message delivery logs (`SENT`, `QUEUED`, `FAILED`). |
| `masdika_configure_whatsapp_autoreply` | Configure Keyword Auto-Reply rules, anti-loop cooldown, AI Bot provider (9Router/OpenAI/Gemini/Claude/Masdika AI), and RAG/Catalog training (`buyUrl`, external `imageUrl`). |
| `masdika_test_whatsapp_ai` | Simulate and test the WhatsApp AI Auto-Reply bot response against a sample incoming message. |

#### 11. NAT VPS (3)
| Tool | Description |
| :--- | :--- |
| `masdika_list_nat_vps` | List all NAT VPS container instances including OS, status, SSH host/port, specs, and port forwards. |
| `masdika_control_nat_vps` | Control power state of a NAT VPS instance (`start`, `stop`, `reboot`, or `status`). |
| `masdika_get_nat_vps_metrics` | Get real-time CPU, memory, disk, and network usage metrics for a NAT VPS instance. |

#### 12. App Platform (PaaS) (3)
| Tool | Description |
| :--- | :--- |
| `masdika_list_app_platform` | List all App Platform (PaaS) deployments including build mode, subdomain URL, and build status. |
| `masdika_control_app_platform` | Control an App Platform deployment (`start`, `stop`, `restart`, or `rebuild`). |
| `masdika_get_app_platform_logs` | Fetch runtime container logs or latest build logs for an App Platform deployment. |

#### 13. Cost Explorer & Budget Guard (3)
| Tool | Description |
| :--- | :--- |
| `masdika_get_cost_explorer` | Get real-time FinOps breakdown across all 11 Masdika Cloud services, 7-day burn rate, estimated balance runout date, and active Budget Guards. |
| `masdika_set_budget_guard` | Create or update a monthly Budget Guard limit and email alert threshold (`ai_gateway` supports Hard Stop). |
| `masdika_delete_budget_guard` | Delete a Budget Guard rule by ID. |

#### 14. IAM Identity Center (3)
| Tool | Description |
| :--- | :--- |
| `masdika_list_iam_members` | List invited/active workspace users, assigned Permission Sets, and recent IAM audit events. |
| `masdika_list_iam_permission_sets` | List Masdika-managed and custom Permission Sets. |
| `masdika_revoke_iam_member` | Revoke workspace IAM access for a member by ID. |

---

### Example AI Prompts

You can speak naturally to your AI editor:

* *"Check my Masdika wallet balance and active services."*
* *"Generate a QRIS invoice for Rp 50,000 wallet top up."*
* *"Create a new PostgreSQL database named 'production-db' and save its connection string to `.env.local`."*
* *"Open inbound TCP port 8080 on VPS 12 in the firewall."*
* *"Generate an AI Gateway API Key named 'Cursor Key' so I can use DeepSeek and Qwen in my IDE."*
* *"Upload `assets/logo.png` to Masdika File CDN and replace the image source in my code."*
* *"List my Email & SMTP services and send a test email from `noreply@masdikacloud.my.id`."*
* *"Deploy a WA Starter WhatsApp OTP Gateway, pair my phone via 8-digit pairing code, and send a test OTP to 081234567890."*

---

### License
MIT Â© [Masdika Cloud](https://www.masdika.id)
