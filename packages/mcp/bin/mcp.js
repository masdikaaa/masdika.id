#!/usr/bin/env node

/**
 * Official Masdika Cloud Model Context Protocol (MCP) Server
 * Connects Cursor, Claude Desktop, Antigravity, and AI Agents to Masdika Cloud infrastructure.
 */

const readline = require("readline");
const https = require("https");
const http = require("http");

const DEFAULT_API_URL = process.env.MASDIKA_API_URL || "https://www.masdika.id/api/v1/mcp";

// Extract API Key from env or command args
let apiKey = process.env.MASDIKA_API_KEY || "";
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if ((args[i] === "--key" || args[i] === "--api-key") && args[i + 1]) {
    apiKey = args[i + 1];
    break;
  }
}

// Fallback Tool definitions for offline discovery or initial handshake
const FALLBACK_TOOLS = [
  // ── 1. BILLING & ACCOUNT ──
  {
    name: "masdika_get_account",
    description: "Get current Masdika Cloud account profile, live wallet balance (Rupiah), AI balance, and active service counts.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_topup",
    description: "Generate an instant top-up invoice for Masdika Wallet with QRIS or Bank Virtual Account (BCA, Mandiri, BRI, BNI).",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number", description: "Top-up amount in Rupiah (min: 10,000, max: 50,000,000)." },
        paymentMethod: { type: "string", description: "Payment method code: 'QRIS', 'BCA', 'MANDIRI', 'BRI', 'BNI', or 'PERMATA' (default: 'QRIS')." },
      },
      required: ["amount"],
    },
  },
  {
    name: "masdika_check_invoice",
    description: "Check the payment status (PAID, PENDING, EXPIRED) and details of a Masdika Cloud invoice by invoice number.",
    inputSchema: {
      type: "object",
      properties: {
        invoiceNumber: { type: "string", description: "The invoice number, e.g., 'INV-TOPUP-...' or 'TOPUP-...'." },
      },
      required: ["invoiceNumber"],
    },
  },
  {
    name: "masdika_list_invoices",
    description: "List recent invoices (PAID, PENDING, EXPIRED) with total amounts, payment methods, and timestamps.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Maximum number of invoices to return (default: 10, max: 50)." },
        status: { type: "string", enum: ["ALL", "PAID", "PENDING", "EXPIRED"], description: "Filter by status (default: 'ALL')." },
      },
    },
  },
  {
    name: "masdika_check_voucher",
    description: "Validate a promotional voucher code or referral discount before applying it to your account.",
    inputSchema: {
      type: "object",
      properties: {
        code: { type: "string", description: "Voucher code (e.g. 'PROMO2026', 'WELCOME')." },
      },
      required: ["code"],
    },
  },
  {
    name: "masdika_transfer_balance",
    description: "Transfer uncommitted Masdika Wallet balance to another Masdika customer account by email (free, commitment-protected).",
    inputSchema: {
      type: "object",
      properties: {
        recipientEmail: { type: "string", description: "Email address of the recipient Masdika customer account." },
        amount: { type: "number", description: "Amount in Rupiah to transfer (min: 1,000, max: 50,000,000)." },
        note: { type: "string", description: "Optional transfer note (max 120 characters)." },
      },
      required: ["recipientEmail", "amount"],
    },
  },

  // ── 2. CLOUD VPS ──
  {
    name: "masdika_list_vps",
    description: "List all Cloud VPS instances owned by the account including status, public IP address, CPU cores, RAM, and Disk specifications.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_control_vps",
    description: "Control power state of a Cloud VPS instance (start, stop, reboot, or check live status).",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
        action: { type: "string", enum: ["start", "stop", "reboot", "status"], description: "Action to perform: 'start', 'stop', 'reboot', or 'status'." },
      },
      required: ["vpsId", "action"],
    },
  },
  {
    name: "masdika_get_vps_metrics",
    description: "Get real-time performance metrics (CPU percentage, memory usage, disk I/O, network traffic) for a Cloud VPS.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
      },
      required: ["vpsId"],
    },
  },
  {
    name: "masdika_upgrade_vps",
    description: "Upgrade or resize CPU cores, RAM, or Disk storage on an active Cloud VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance to upgrade." },
        cpuCores: { type: "number", description: "Target number of CPU cores (e.g. 2, 4, 8)." },
        ramGb: { type: "number", description: "Target RAM size in GB (e.g. 2, 4, 8, 16)." },
        diskGb: { type: "number", description: "Target Disk size in GB (e.g. 40, 80, 160)." },
      },
      required: ["vpsId"],
    },
  },
  {
    name: "masdika_reinstall_vps",
    description: "Reinstall clean OS image on a Cloud VPS instance (Ubuntu 24.04, Debian 12, Rocky Linux 9, Windows Server, etc.).",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance to reinstall." },
        templateName: { type: "string", description: "Target OS template name (e.g. 'ubuntu-24.04-standard', 'debian-12-standard', 'rockylinux-9-standard')." },
        password: { type: "string", description: "New root/administrator password (minimum 8 characters with letters and numbers)." },
      },
      required: ["vpsId", "templateName", "password"],
    },
  },
  {
    name: "masdika_create_vps_snapshot",
    description: "Take a point-in-time snapshot backup of a Cloud VPS before making configuration changes.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
        snapshotName: { type: "string", description: "Unique name for the snapshot (alphanumeric, e.g. 'pre_update_snap')." },
        description: { type: "string", description: "Optional description explaining the snapshot purpose." },
      },
      required: ["vpsId", "snapshotName"],
    },
  },
  {
    name: "masdika_list_vps_snapshots",
    description: "List all existing snapshots and rollback points created for a Cloud VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
      },
      required: ["vpsId"],
    },
  },
  {
    name: "masdika_reset_vps_password",
    description: "Reset the root/administrator password for a Cloud VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
        password: { type: "string", description: "New root/administrator password (min 8 chars)." },
      },
      required: ["vpsId", "password"],
    },
  },
  {
    name: "masdika_list_vps_firewall",
    description: "List all active Proxmox firewall rules (inbound/outbound) configured for a Cloud VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
      },
      required: ["vpsId"],
    },
  },
  {
    name: "masdika_add_vps_firewall",
    description: "Add a new inbound or outbound firewall rule (ACCEPT/DROP/REJECT) to a Cloud VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        vpsId: { type: "number", description: "The ID of the VPS instance." },
        type: { type: "string", enum: ["in", "out"], description: "Traffic direction: 'in' (inbound) or 'out' (outbound)." },
        action: { type: "string", enum: ["ACCEPT", "DROP", "REJECT"], description: "Rule action: 'ACCEPT', 'DROP', or 'REJECT'." },
        proto: { type: "string", enum: ["tcp", "udp", "icmp", "any"], description: "Network protocol (e.g. 'tcp', 'udp')." },
        dport: { type: "string", description: "Destination port or range (e.g. '80', '443', '8000:8080')." },
        source: { type: "string", description: "Optional source IP or CIDR." },
        comment: { type: "string", description: "Optional rule comment." },
      },
      required: ["vpsId", "type", "action"],
    },
  },

  // ── 3. MANAGED DATABASE ──
  {
    name: "masdika_list_databases",
    description: "List all Managed Databases (PostgreSQL, MySQL, Redis, MongoDB) including connection endpoints, ports, and status.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_database",
    description: "Provision a new Managed Database (PostgreSQL, MySQL, or Redis) on Masdika Cloud Kubernetes cluster.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Instance name for the database (e.g. 'my-app-db')." },
        dbType: { type: "string", enum: ["POSTGRES", "MYSQL", "MARIADB", "MONGODB"], description: "Database engine: 'POSTGRES', 'MYSQL', 'MARIADB', or 'MONGODB'." },
        planName: { type: "string", description: "Plan name: 'Starter' (1GB RAM, 10GB SSD) or 'Developer' (2GB RAM, 25GB SSD). Default: 'Starter'." },
      },
      required: ["name", "dbType"],
    },
  },
  {
    name: "masdika_control_database",
    description: "Control power state of a Managed Database on Kubernetes (start, stop, or restart).",
    inputSchema: {
      type: "object",
      properties: {
        dbId: { type: "number", description: "The ID of the Managed Database instance." },
        action: { type: "string", enum: ["start", "stop", "restart"], description: "Action to perform: 'start', 'stop', or 'restart'." },
      },
      required: ["dbId", "action"],
    },
  },
  {
    name: "masdika_get_database_connection",
    description: "Retrieve connection string, host, port, username, and password for a Managed Database.",
    inputSchema: {
      type: "object",
      properties: {
        dbId: { type: "number", description: "The ID of the Managed Database instance." },
      },
      required: ["dbId"],
    },
  },
  {
    name: "masdika_delete_database",
    description: "Safely delete and deprovision a Managed Database instance from Kubernetes cluster.",
    inputSchema: {
      type: "object",
      properties: {
        dbId: { type: "number", description: "The ID of the Managed Database to delete." },
      },
      required: ["dbId"],
    },
  },

  // ── 4. MANAGED APPLICATIONS ──
  {
    name: "masdika_list_apps",
    description: "List all Managed Applications (n8n, OmniRoute, 9Router, OpenClaw, Hermes Agent, OpenCode, WordPress) deployed on Masdika.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_deploy_app",
    description: "Deploy a high-availability Managed Application on Masdika Kubernetes cluster (OmniRoute, n8n, 9Router, OpenClaw, etc.).",
    inputSchema: {
      type: "object",
      properties: {
        appType: { type: "string", enum: ["omniroute", "n8n", "9router", "openclaw", "hermes", "opencode", "wordpress"], description: "Application engine type." },
        name: { type: "string", description: "Instance name for the application." },
      },
      required: ["appType", "name"],
    },
  },
  {
    name: "masdika_control_app",
    description: "Control power state of a Managed Application on Kubernetes (start, stop, or restart).",
    inputSchema: {
      type: "object",
      properties: {
        appId: { type: "number", description: "The ID of the Managed Application instance." },
        action: { type: "string", enum: ["start", "stop", "restart"], description: "Action to perform: 'start', 'stop', or 'restart'." },
      },
      required: ["appId", "action"],
    },
  },
  {
    name: "masdika_get_app_logs",
    description: "Fetch real-time pod/container logs for a Managed Application to debug runtime errors.",
    inputSchema: {
      type: "object",
      properties: {
        appId: { type: "number", description: "The ID of the Managed Application instance." },
        lines: { type: "number", description: "Number of tail log lines to fetch (default: 50, max: 200)." },
      },
      required: ["appId"],
    },
  },
  {
    name: "masdika_delete_app",
    description: "Safely terminate and remove a Managed Application from Kubernetes cluster.",
    inputSchema: {
      type: "object",
      properties: {
        appId: { type: "number", description: "The ID of the Managed Application to delete." },
      },
      required: ["appId"],
    },
  },

  // ── 5. STORAGE & CDN ──
  {
    name: "masdika_upload_cdn",
    description: "Upload a file or script directly to Masdika File CDN and receive an instant, high-speed public CDN delivery link.",
    inputSchema: {
      type: "object",
      properties: {
        fileName: { type: "string", description: "File name with extension (e.g. 'index.html', 'schema.sql', 'banner.png')." },
        content: { type: "string", description: "File content as plain text or base64 encoded string." },
        isBase64: { type: "boolean", description: "Set to true if content is base64 encoded." },
        mimeType: { type: "string", description: "MIME type (e.g. 'text/plain', 'image/png', 'application/json')." },
      },
      required: ["fileName", "content"],
    },
  },
  {
    name: "masdika_list_cdn_files",
    description: "List recent files and media uploaded to Masdika File CDN with download URLs and file sizes.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Number of files to return (default: 20, max: 50)." },
      },
    },
  },
  {
    name: "masdika_delete_cdn_file",
    description: "Delete a previously uploaded file from Masdika File CDN by its token or file ID.",
    inputSchema: {
      type: "object",
      properties: {
        token: { type: "string", description: "The public token or file ID of the CDN asset to delete." },
      },
      required: ["token"],
    },
  },
  {
    name: "masdika_list_storage",
    description: "List S3-compatible Object Storage services, storage consumption, buckets, and S3 API endpoint.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_bucket",
    description: "Create a new S3-compatible Object Storage bucket on Masdika Cloud.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Globally unique bucket name (e.g. 'my-app-backups')." },
        visibility: { type: "string", enum: ["PRIVATE", "PUBLIC"], description: "Bucket visibility: 'PRIVATE' or 'PUBLIC' (default: 'PRIVATE')." },
      },
      required: ["name"],
    },
  },
  {
    name: "masdika_create_s3_key",
    description: "Generate S3 API credentials (Access Key ID & Secret Access Key) to connect AWS CLI, rclone, or MinIO clients.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Friendly key identifier (e.g. 'Backup Script Key')." },
        permission: { type: "string", enum: ["READ_WRITE", "READ_ONLY"], description: "Access permission (default: 'READ_WRITE')." },
      },
    },
  },
  {
    name: "masdika_list_s3_keys",
    description: "List active S3 Object Storage API access keys and credentials.",
    inputSchema: { type: "object", properties: {} },
  },

  // ── 6. AI GATEWAY ──
  {
    name: "masdika_list_ai_models",
    description: "List all active AI & LLM models (DeepSeek, Qwen, Gemini, Claude, Llama) with live token pricing on Masdika AI Gateway.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_ai_key",
    description: "Generate a new Masdika AI Gateway API Key (masdika_ai_...) to connect Cursor, Claude, OpenAI SDK, and aider directly to models like Qwen 2.5, DeepSeek, and Gemini.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Friendly name for the key (e.g. 'Cursor Key', 'Dev Script Key'). Default: 'Masdika AI Key'." },
      },
    },
  },
  {
    name: "masdika_list_ai_keys",
    description: "List all generated Masdika AI Gateway API Keys on your account.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_revoke_ai_key",
    description: "Revoke and permanently delete a Masdika AI Gateway API Key by ID.",
    inputSchema: {
      type: "object",
      properties: {
        keyId: { type: "number", description: "The ID of the AI Gateway key to revoke." },
      },
      required: ["keyId"],
    },
  },
  {
    name: "masdika_topup_ai_balance",
    description: "Transfer balance from your main Masdika Wallet directly into your AI Gateway balance for LLM token usage, with optional AI bonus voucher code.",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number", description: "Amount in Rupiah to transfer (min: 10,000)." },
        voucherCode: { type: "string", description: "Optional AI Credit bonus voucher code." },
      },
      required: ["amount"],
    },
  },

  // ── 7. NETWORK & SECURITY ──
  {
    name: "masdika_list_ssh_keys",
    description: "List all registered SSH public keys on your account used for passwordless Cloud VPS authentication.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_ssh_key",
    description: "Add a new SSH public key to your Masdika account for passwordless Cloud VPS authentication.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Name/label for the SSH key (e.g. 'MacBook Pro Key')." },
        publicKey: { type: "string", description: "OpenSSH public key string (e.g. 'ssh-ed25519 AAAAC3...')." },
      },
      required: ["name", "publicKey"],
    },
  },
  {
    name: "masdika_delete_ssh_key",
    description: "Remove a registered SSH public key from your Masdika Cloud account.",
    inputSchema: {
      type: "object",
      properties: {
        keyId: { type: "number", description: "The ID of the SSH key to delete." },
      },
      required: ["keyId"],
    },
  },
  {
    name: "masdika_list_reserved_ips",
    description: "List Elastic Static Reserved IP addresses and see which VPS instance each IP is attached to.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_list_cloudflared_tunnels",
    description: "List all active Cloudflare Tunnels configured on your account, including tunnel IDs and public hostnames.",
    inputSchema: { type: "object", properties: {} },
  },

  // ── 8. SUPPORT ──
  {
    name: "masdika_list_tickets",
    description: "List recent support tickets and inquiries opened by the user with status and priority.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_ticket",
    description: "Open a new support ticket with Masdika Cloud technical and billing support engineers.",
    inputSchema: {
      type: "object",
      properties: {
        subject: { type: "string", description: "Ticket subject or title summarizing the inquiry." },
        message: { type: "string", description: "Detailed message description of the issue or question." },
        priority: { type: "string", enum: ["LOW", "NORMAL", "HIGH", "URGENT"], description: "Ticket priority level (default: 'NORMAL')." },
        service: { type: "string", description: "Related service (e.g. 'Cloud VPS', 'Managed Database', 'AI Gateway', 'Billing')." },
      },
      required: ["subject", "message"],
    },
  },
  {
    name: "masdika_reply_ticket",
    description: "Send a reply or additional message to an open support ticket.",
    inputSchema: {
      type: "object",
      properties: {
        ticketId: { type: "string", description: "The ticket ID, e.g. 'TCK-XXXXX'." },
        message: { type: "string", description: "Message reply content." },
      },
      required: ["ticketId", "message"],
    },
  },

  // ── 9. EMAIL & SMTP RELAY ──
  {
    name: "masdika_list_email_services",
    description: "List all active Email & SMTP Relay services, configured domains, mailboxes, and SMTP/IMAP connection endpoints.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_email_mailbox",
    description: "Create a new mailbox under an Email & SMTP Relay service (quota is automatically allocated from your plan storage).",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The Email & SMTP service ID." },
        domainId: { type: "number", description: "The domain ID (from masdika_list_email_services)." },
        localPart: { type: "string", description: "Mailbox username before @ (e.g. 'noreply', 'support')." },
        password: { type: "string", description: "Mailbox password (8-128 characters)." },
      },
      required: ["serviceId", "domainId", "localPart", "password"],
    },
  },
  {
    name: "masdika_delete_email_mailbox",
    description: "Permanently delete a mailbox from an Email & SMTP Relay service.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The Email & SMTP service ID." },
        mailboxId: { type: "number", description: "The mailbox ID to delete." },
      },
      required: ["serviceId", "mailboxId"],
    },
  },
  {
    name: "masdika_send_email",
    description: "Send a transactional email via Masdika Email & SMTP Relay using one of your active mailboxes.",
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Sender mailbox email address owned by your account." },
        to: { type: "string", description: "Recipient email address(es), comma-separated." },
        subject: { type: "string", description: "Email subject line." },
        text: { type: "string", description: "Plain text body (optional if html is provided)." },
        html: { type: "string", description: "HTML body (optional if text is provided)." },
        fromName: { type: "string", description: "Optional display name for the sender." },
        cc: { type: "string", description: "Optional CC recipient(s), comma-separated." },
        bcc: { type: "string", description: "Optional BCC recipient(s), comma-separated." },
      },
      required: ["from", "to", "subject"],
    },
  },
  {
    name: "masdika_get_email_delivery_logs",
    description: "Fetch recent SMTP delivery, bounce, and deferral logs for an Email & SMTP Relay service.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The Email & SMTP service ID." },
        limit: { type: "number", description: "Max log entries to return (1-100, default 25)." },
      },
      required: ["serviceId"],
    },
  },

  // ── 10. WHATSAPP OTP GATEWAY ──
  {
    name: "masdika_list_whatsapp_plans",
    description: "List all 8 official WhatsApp OTP Gateway plans with monthly prices, Pay-As-You-Go hourly rates, max paired devices, and daily send limits.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_list_whatsapp_services",
    description: "List all active WhatsApp OTP Gateway services owned by the account, including plan, daily quota usage, OTP Studio defaults, and paired device sessions.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_create_whatsapp_service",
    description: "Deploy and provision a new WhatsApp OTP Gateway instance (deducts upfront balance and generates invoice).",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Gateway display name (e.g. 'Auth OTP Prod')." },
        planId: { type: "string", description: "Plan ID or name (e.g. 'wa-nano', 'wa-starter', 'wa-pro', 'wa-enterprise')." },
        billingMode: { type: "string", enum: ["PAYG", "MONTHLY"], description: "Billing mode: 'PAYG' (hourly) or 'MONTHLY' (default: 'PAYG')." },
      },
      required: ["name", "planId"],
    },
  },
  {
    name: "masdika_upgrade_whatsapp_service",
    description: "Upgrade or resize an active WhatsApp OTP Gateway to a different tier (updates maxDevices and dailySendLimit with zero data loss).",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        planId: { type: "string", description: "Target plan ID or name (e.g. 'wa-starter', 'wa-growth', 'wa-pro')." },
      },
      required: ["serviceId", "planId"],
    },
  },
  {
    name: "masdika_delete_whatsapp_service",
    description: "Permanently terminate a WhatsApp OTP Gateway, disconnect all paired devices, and clean up custom banners.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID to terminate." },
      },
      required: ["serviceId"],
    },
  },
  {
    name: "masdika_update_whatsapp_studio",
    description: "Update Branded OTP Studio defaults (brand name, footer text, copy label, or banner image URL/data URI) for a WhatsApp OTP Gateway.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        defaultBrandName: { type: "string", description: "Default brand header shown in OTP messages." },
        defaultFooterText: { type: "string", description: "Default confidential footer text shown below OTP code." },
        defaultCopyLabel: { type: "string", description: "Default copy label (e.g. 'Salin OTP')." },
        defaultBannerUrl: { type: "string", description: "HTTPS image URL, base64 data URI, or empty string '' to remove custom banner." },
      },
      required: ["serviceId"],
    },
  },
  {
    name: "masdika_manage_whatsapp_session",
    description: "Manage paired WhatsApp device sessions under a gateway: create (QR or 8-digit pairing code), check live status, reconnect, resume, logout, delete, or update webhook & anti-ban typing settings.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        action: { type: "string", enum: ["create", "status", "reconnect", "resume", "logout", "delete", "update_webhook"], description: "Session management action." },
        sessionId: { type: "number", description: "Target session ID (required for reconnect, resume, logout, delete, update_webhook)." },
        label: { type: "string", description: "Device label (for create or update_webhook)." },
        pairingPhone: { type: "string", description: "Optional phone number (e.g. '6281234567890') to request an 8-digit pairing code instead of QR." },
        webhookUrl: { type: "string", description: "HTTPS webhook URL for delivery & incoming message callbacks (or empty string to clear)." },
        webhookSecret: { type: "string", description: "Optional HMAC-SHA256 webhook signing secret." },
        simulateTyping: { type: "boolean", description: "Enable/disable anti-ban 'typing...' presence before sending." },
      },
      required: ["serviceId", "action"],
    },
  },
  {
    name: "masdika_send_whatsapp_otp",
    description: "Send a branded WhatsApp OTP verification code via a paired device (supports custom brandName, default/custom banner, and anti-ban typing simulation).",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        to: { type: "string", description: "Recipient WhatsApp phone number (e.g. '081234567890' or '6281234567890')." },
        otpCode: { type: "string", description: "OTP code to send (auto-generates a 6-digit code if omitted)." },
        brandName: { type: "string", description: "Optional brand name override." },
        footerText: { type: "string", description: "Optional footer text override." },
        message: { type: "string", description: "Optional custom intro message." },
        useDefaultBanner: { type: "boolean", description: "Attach the gateway's default branded banner image (default: true)." },
        simulateTyping: { type: "boolean", description: "Simulate 'typing...' presence before sending (default: session setting)." },
        sessionId: { type: "number", description: "Optional specific paired session ID (defaults to first CONNECTED device)." },
      },
      required: ["serviceId", "to"],
    },
  },
  {
    name: "masdika_send_whatsapp_message",
    description: "Send a custom WhatsApp text, media (image/PDF), location pin, or contact vCard message via a paired device.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        to: { type: "string", description: "Recipient phone number or Group JID (e.g. '081234567890' or '120363...@g.us')." },
        message: { type: "string", description: "Text message or media caption." },
        mediaUrl: { type: "string", description: "Optional public HTTPS URL to an image, PDF, or document." },
        mimeType: { type: "string", description: "Optional MIME type (e.g. 'application/pdf', 'image/webp')." },
        filename: { type: "string", description: "Optional filename for document attachments (e.g. 'invoice.pdf')." },
        location: { type: "object", description: "Optional GPS location pin.", properties: { latitude: { type: "number" }, longitude: { type: "number" }, name: { type: "string" }, address: { type: "string" } } },
        contact: { type: "object", description: "Optional contact vCard.", properties: { name: { type: "string" }, phone: { type: "string" } } },
        simulateTyping: { type: "boolean", description: "Simulate 'typing...' presence before sending." },
        sessionId: { type: "number", description: "Optional specific paired session ID." },
      },
      required: ["serviceId", "to"],
    },
  },
  {
    name: "masdika_send_whatsapp_bulk",
    description: "Queue a bulk WhatsApp broadcast (up to 250 recipients per batch) with anti-ban jitter and typing simulation.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        recipients: { type: "array", items: { type: "string" }, description: "List of recipient phone numbers or Group JIDs (1-250)." },
        message: { type: "string", description: "Broadcast text or media caption." },
        mediaUrl: { type: "string", description: "Optional public HTTPS media URL." },
        mimeType: { type: "string", description: "Optional MIME type." },
        filename: { type: "string", description: "Optional attachment filename." },
        simulateTyping: { type: "boolean", description: "Simulate 'typing...' presence before each message." },
        sessionId: { type: "number", description: "Optional specific paired session ID." },
      },
      required: ["serviceId", "recipients", "message"],
    },
  },
  {
    name: "masdika_check_whatsapp_numbers",
    description: "Verify whether up to 100 phone numbers are registered and active on WhatsApp before sending messages.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        phones: { type: "array", items: { type: "string" }, description: "Phone numbers to check (1-100)." },
        sessionId: { type: "number", description: "Optional specific paired session ID." },
      },
      required: ["serviceId", "phones"],
    },
  },
  {
    name: "masdika_list_whatsapp_groups",
    description: "List all WhatsApp groups joined by a paired device along with their Group JIDs (@g.us) and names.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        sessionId: { type: "number", description: "Optional specific paired session ID." },
      },
      required: ["serviceId"],
    },
  },
  {
    name: "masdika_get_whatsapp_logs",
    description: "Fetch recent WhatsApp OTP & message delivery logs (SENT, QUEUED, FAILED) for a gateway.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        limit: { type: "number", description: "Max log entries to return (1-100, default 25)." },
      },
      required: ["serviceId"],
    },
  },
  {
    name: "masdika_configure_whatsapp_autoreply",
    description: "Configure WhatsApp Smart Auto-Reply keyword rules, anti-loop cooldown, AI Bot provider (9Router/OpenAI/Gemini/Anthropic/Masdika AI), group anti-spam, and RAG/Catalog/Q&A knowledge base.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        autoReplyEnabled: { type: "boolean", description: "Enable/disable keyword auto-reply rules." },
        autoReplyCooldown: { type: "number", description: "Per-sender cooldown in seconds (15-3600, default 60)." },
        autoReplyRules: { type: "array", description: "Optional list of keyword rules.", items: { type: "object" } },
        aiAutoReplyEnabled: { type: "boolean", description: "Enable/disable AI Bot auto-reply." },
        aiProvider: { type: "string", description: "MASDIKA_AI | CUSTOM_OPENAI | GEMINI | ANTHROPIC." },
        aiBaseUrl: { type: "string", description: "OpenAI-compatible Base URL (e.g. https://api.9router.com/v1)." },
        aiApiKey: { type: "string", description: "Provider API key (stored encrypted at rest)." },
        clearAiApiKey: { type: "boolean", description: "Set true to remove saved AI API key." },
        aiModel: { type: "string", description: "Model ID (e.g. gpt-4o-mini, gemini-2.0-flash)." },
        aiSystemPrompt: { type: "string", description: "System persona & store instructions for the AI bot." },
        aiTemperature: { type: "number", description: "Temperature 0.0-1.5 (default 0.4)." },
        aiMaxTokens: { type: "number", description: "Max reply tokens 64-2048 (default 500)." },
        aiKnowledge: { type: "object", description: "Training knowledge base (products, qaPairs, ragChunks)." },
        groupConfig: { type: "object", description: "Group auto-reply & anti-spam rules." },
      },
      required: ["serviceId"],
    },
  },
  {
    name: "masdika_test_whatsapp_ai",
    description: "Simulate and test the WhatsApp AI Auto-Reply bot response against a sample incoming message.",
    inputSchema: {
      type: "object",
      properties: {
        serviceId: { type: "number", description: "The WhatsApp OTP Gateway service ID." },
        message: { type: "string", description: "Sample incoming WhatsApp user message to test." },
        history: { type: "array", description: "Optional recent conversation turns.", items: { type: "object" } },
        aiProvider: { type: "string", description: "Optional override provider." },
        aiModel: { type: "string", description: "Optional override model ID." },
        aiSystemPrompt: { type: "string", description: "Optional override system prompt." },
      },
      required: ["serviceId", "message"],
    },
  },

  // ── 12. NAT VPS ──
  {
    name: "masdika_list_nat_vps",
    description: "List all NAT VPS container instances owned by the account.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_control_nat_vps",
    description: "Control power state of a NAT VPS instance (start, stop, reboot, or check live pod status).",
    inputSchema: {
      type: "object",
      properties: {
        natVpsId: { type: "number", description: "The ID of the NAT VPS instance." },
        action: { type: "string", enum: ["start", "stop", "reboot", "status"], description: "Action to perform." },
      },
      required: ["natVpsId", "action"],
    },
  },
  {
    name: "masdika_get_nat_vps_metrics",
    description: "Get real-time CPU, memory, disk, and network usage metrics for a NAT VPS instance.",
    inputSchema: {
      type: "object",
      properties: {
        natVpsId: { type: "number", description: "The ID of the NAT VPS instance." },
      },
      required: ["natVpsId"],
    },
  },

  // ── 13. APP PLATFORM (PAAS) ──
  {
    name: "masdika_list_app_platform",
    description: "List all App Platform (PaaS) deployments owned by the account.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "masdika_control_app_platform",
    description: "Control an App Platform deployment (start, stop, restart, or trigger a fresh rebuild).",
    inputSchema: {
      type: "object",
      properties: {
        appId: { type: "number", description: "The ID of the App Platform service." },
        action: { type: "string", enum: ["start", "stop", "restart", "rebuild"], description: "Action to perform." },
      },
      required: ["appId", "action"],
    },
  },
  {
    name: "masdika_get_app_platform_logs",
    description: "Fetch runtime container logs or latest build logs for an App Platform deployment.",
    inputSchema: {
      type: "object",
      properties: {
        appId: { type: "number", description: "The ID of the App Platform service." },
        type: { type: "string", enum: ["runtime", "build"], description: "Log type: 'runtime' (default) or 'build'." },
      },
      required: ["appId"],
    },
  },
];

function sendJson(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function sendError(id, code, message) {
  sendJson({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
}

function forwardToMasdika(payload) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(DEFAULT_API_URL);
    const isLocalhost = urlObj.hostname === "localhost" || urlObj.hostname === "127.0.0.1";
    if (urlObj.protocol !== "https:" && !(urlObj.protocol === "http:" && isLocalhost)) {
      reject(new Error("Refusing to send Masdika API key over insecure http:// to a non-localhost host."));
      return;
    }
    const client = urlObj.protocol === "http:" ? http : https;
    const bodyStr = JSON.stringify(payload);
    const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

    const req = client.request(
      urlObj,
      {
        method: "POST",
        timeout: 30000,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(bodyStr),
          Authorization: `Bearer ${apiKey}`,
          "User-Agent": "Masdika-MCP/1.0.0",
        },
      },
      (res) => {
        let data = "";
        let totalBytes = 0;
        res.on("data", (chunk) => {
          totalBytes += Buffer.byteLength(chunk);
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy(new Error("MCP response exceeded maximum allowed size."));
            return;
          }
          data += chunk;
        });
        res.on("end", () => {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed);
          } catch (e) {
            resolve({
              jsonrpc: "2.0",
              id: payload.id,
              result: {
                content: [{ type: "text", text: data || `HTTP status ${res.statusCode}` }],
                isError: res.statusCode >= 400,
              },
            });
          }
        });
      }
    );

    req.on("timeout", () => {
      req.destroy(new Error("Request to Masdika MCP API timed out after 30s."));
    });

    req.on("error", (err) => {
      reject(err);
    });

    req.write(bodyStr);
    req.end();
  });
}

// Stdio JSON-RPC Listener Loop
const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let message;
  try {
    message = JSON.parse(trimmed);
  } catch (err) {
    sendError(null, -32700, "Parse error");
    return;
  }

  const { id, method, params } = message;

  // Handle standard MCP lifecycle
  if (method === "initialize") {
    sendJson({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: {
            listChanged: false,
          },
        },
        serverInfo: {
          name: "masdika-mcp",
          version: "1.3.1",
        },
      },
    });
    return;
  }

  if (method === "notifications/initialized") {
    // Protocol notification acknowledgment, no response required
    return;
  }

  if (method === "tools/list") {
    // Try fetching live tools from API, fall back if offline
    try {
      const remoteRes = await forwardToMasdika({ jsonrpc: "2.0", id, method: "tools/list" });
      if (remoteRes && remoteRes.result && remoteRes.result.tools) {
        sendJson(remoteRes);
        return;
      }
    } catch {
      // ignore, fall back to local schema
    }

    sendJson({
      jsonrpc: "2.0",
      id,
      result: {
        tools: FALLBACK_TOOLS,
      },
    });
    return;
  }

  if (method === "tools/call") {
    if (!apiKey) {
      sendJson({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: "⚠️ MASDIKA_API_KEY is not set.\nPlease obtain your API Key from https://www.masdika.id/dashboard/mcp and configure it in your MCP settings.",
            },
          ],
          isError: true,
        },
      });
      return;
    }

    try {
      const response = await forwardToMasdika({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params,
      });
      sendJson(response);
    } catch (err) {
      sendJson({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: `Network error connecting to Masdika Cloud: ${err.message}`,
            },
          ],
          isError: true,
        },
      });
    }
    return;
  }

  // Unknown method
  sendError(id, -32601, `Method not found: ${method}`);
});

process.stderr.write("[Masdika MCP] Server running on stdio transport.\n");
