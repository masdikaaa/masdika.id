import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { encryptDeterministic, decryptDeterministic } from '@/lib/encryption';
import { generateSecret, generateURI, verify } from 'otplib';
import fs from 'fs';
import path from 'path';
import { requireAuth } from '@/lib/auth-middleware';
import { getUploadsDir } from '@/lib/file-utils';
import { invalidateRustFSCache } from '@/lib/rustfs';
import { invalidateCustomerRustFSCache } from '@/lib/customer-rustfs';
import { invalidateK8sClusterConfigCache, validateSafeKubeConfig } from '@/lib/k8s-database';
import { getNatVpsLiveClusterCapacity } from '@/lib/k8s-nat-vps';
import { invalidatePublicSettingsCache } from '@/lib/settings';
import { invalidatePowerDnsCache } from '@/lib/powerdns';
import { invalidateWaGatewayCache } from '@/lib/wa-gateway';
import { invalidateSmtpConfigCache } from '@/lib/kumo-mail';
import { SERVICE_SETTING_KEYS } from '@/lib/service-availability';
import { revalidatePath } from 'next/cache';
import { checkRateLimit } from '@/lib/rate-limit';
import { validateClusterOrStorageEndpoint } from '@/lib/ssrf';

const MASKED_SECRET = '••••••••';

export async function GET() {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  try {
    const user = await prisma.user.findUnique({ where: { id: auth.userId } });
    const settings = await prisma.setting.findMany();
    
    // Convert settings array to object
    const settingsObj = settings.reduce((acc: any, curr) => {
      acc[curr.key] = curr.value;
      return acc;
    }, {});

    // Never expose raw secrets in settings responses
    settingsObj['twoFactorEnabled'] = settingsObj['twoFactorEnabled'] === 'true' ? 'true' : 'false';
    delete settingsObj['twoFactorSecret'];
    delete settingsObj['email_blast_smtp_pass'];

    const hasRustFsSecret = Boolean(settingsObj['rustfs_secret_key'] || process.env.RUSTFS_SECRET_KEY);
    settingsObj['rustfs_endpoint'] = settingsObj['rustfs_endpoint'] || process.env.RUSTFS_ENDPOINT || '';
    settingsObj['rustfs_access_key'] = settingsObj['rustfs_access_key'] || process.env.RUSTFS_ACCESS_KEY || '';
    settingsObj['rustfs_secret_key'] = hasRustFsSecret ? MASKED_SECRET : '';
    settingsObj['rustfs_bucket'] = settingsObj['rustfs_bucket'] || process.env.RUSTFS_BUCKET || 'masdika-cdn';
    settingsObj['rustfs_media_bucket'] = settingsObj['rustfs_media_bucket'] || process.env.RUSTFS_MEDIA_BUCKET || 'masdika-media';
    settingsObj['rustfs_ticket_bucket'] = settingsObj['rustfs_ticket_bucket'] || process.env.RUSTFS_TICKET_BUCKET || 'masdika-ticket';
    settingsObj['rustfs_whatsapp_bucket'] = settingsObj['rustfs_whatsapp_bucket'] || process.env.RUSTFS_WHATSAPP_BUCKET || 'masdika-whatsapp';
    settingsObj['rustfs_enabled'] = settingsObj['rustfs_enabled'] ?? (process.env.RUSTFS_ENABLED ?? 'false');

    // Customer RustFS (File CDN & Object Storage) Settings
    const hasCustomerRustFsSecret = Boolean(settingsObj['customer_rustfs_secret_key'] || process.env.CUSTOMER_RUSTFS_SECRET_KEY);
    settingsObj['customer_rustfs_enabled'] = settingsObj['customer_rustfs_enabled'] ?? (process.env.CUSTOMER_RUSTFS_ENABLED ?? 'false');
    settingsObj['customer_rustfs_endpoint'] = settingsObj['customer_rustfs_endpoint'] || process.env.CUSTOMER_RUSTFS_ENDPOINT || '';
    settingsObj['customer_rustfs_public_endpoint'] = settingsObj['customer_rustfs_public_endpoint'] || process.env.CUSTOMER_RUSTFS_PUBLIC_ENDPOINT || '';
    settingsObj['customer_rustfs_console_url'] = settingsObj['customer_rustfs_console_url'] || process.env.CUSTOMER_RUSTFS_CONSOLE_URL || '';
    settingsObj['customer_rustfs_access_key'] = settingsObj['customer_rustfs_access_key'] || process.env.CUSTOMER_RUSTFS_ACCESS_KEY || '';
    settingsObj['customer_rustfs_secret_key'] = hasCustomerRustFsSecret ? MASKED_SECRET : '';
    settingsObj['customer_rustfs_cdn_bucket_prefix'] = settingsObj['customer_rustfs_cdn_bucket_prefix'] || 'masdika-cdn-u';
    for (const serviceKey of SERVICE_SETTING_KEYS) {
      settingsObj[serviceKey] = settingsObj[serviceKey] ?? 'true';
    }
    settingsObj['object_storage_rate_per_gb'] = settingsObj['object_storage_rate_per_gb'] || '500';

    // Managed Database (Kubernetes API) Cluster Settings
    const hasKubeconfig = Boolean(settingsObj['managed_db_kubeconfig'] || process.env.MANAGED_DB_KUBECONFIG);
    const hasServiceToken = Boolean(settingsObj['managed_db_service_token'] || process.env.MANAGED_DB_SERVICE_TOKEN);
    settingsObj['managed_db_auth_mode'] = settingsObj['managed_db_auth_mode'] || 'KUBECONFIG';
    settingsObj['managed_db_api_server'] = settingsObj['managed_db_api_server'] || process.env.MANAGED_DB_API_SERVER || '';
    settingsObj['managed_db_kubeconfig'] = hasKubeconfig ? MASKED_SECRET : '';
    settingsObj['managed_db_service_token'] = hasServiceToken ? MASKED_SECRET : '';
    settingsObj['managed_db_skip_tls'] = settingsObj['managed_db_skip_tls'] ?? 'true';
    settingsObj['managed_db_ca_cert'] = settingsObj['managed_db_ca_cert'] || '';
    settingsObj['managed_db_public_domain'] = settingsObj['managed_db_public_domain'] || process.env.MANAGED_DB_PUBLIC_DOMAIN || '';
    settingsObj['managed_db_public_ip'] = settingsObj['managed_db_public_ip'] || process.env.MANAGED_DB_PUBLIC_IP || '';
    settingsObj['managed_db_pma_url'] = settingsObj['managed_db_pma_url'] || process.env.MANAGED_DB_PMA_URL || '';
    settingsObj['managed_db_pgadmin_url'] = settingsObj['managed_db_pgadmin_url'] || process.env.MANAGED_DB_PGADMIN_URL || '';
    settingsObj['managed_db_mongo_url'] = settingsObj['managed_db_mongo_url'] || process.env.MANAGED_DB_MONGO_URL || '';

    // Managed Apps (Kubernetes API) Cluster Settings
    const hasAppKubeconfig = Boolean(settingsObj['managed_app_kubeconfig'] || process.env.MANAGED_APP_KUBECONFIG);
    const hasAppServiceToken = Boolean(settingsObj['managed_app_service_token'] || process.env.MANAGED_APP_SERVICE_TOKEN);
    settingsObj['managed_app_auth_mode'] = settingsObj['managed_app_auth_mode'] || 'KUBECONFIG';
    settingsObj['managed_app_api_server'] = settingsObj['managed_app_api_server'] || process.env.MANAGED_APP_API_SERVER || '';
    settingsObj['managed_app_kubeconfig'] = hasAppKubeconfig ? MASKED_SECRET : '';
    settingsObj['managed_app_service_token'] = hasAppServiceToken ? MASKED_SECRET : '';
    settingsObj['managed_app_skip_tls'] = settingsObj['managed_app_skip_tls'] ?? 'true';
    settingsObj['managed_app_ca_cert'] = settingsObj['managed_app_ca_cert'] || '';
    settingsObj['managed_app_public_domain'] = settingsObj['managed_app_public_domain'] || process.env.MANAGED_APP_PUBLIC_DOMAIN || '';
    settingsObj['managed_app_public_ip'] = settingsObj['managed_app_public_ip'] || process.env.MANAGED_APP_PUBLIC_IP || '';

    // Cloud Apps / App Platform (Kubernetes API) Cluster Settings
    const hasAppPlatformKubeconfig = Boolean(settingsObj['app_platform_kubeconfig'] || process.env.APP_PLATFORM_KUBECONFIG);
    const hasAppPlatformServiceToken = Boolean(settingsObj['app_platform_service_token'] || process.env.APP_PLATFORM_SERVICE_TOKEN);
    settingsObj['app_platform_auth_mode'] = settingsObj['app_platform_auth_mode'] || 'KUBECONFIG';
    settingsObj['app_platform_api_server'] = settingsObj['app_platform_api_server'] || process.env.APP_PLATFORM_API_SERVER || 'https://192.168.79.20:6443';
    settingsObj['app_platform_kubeconfig'] = hasAppPlatformKubeconfig ? MASKED_SECRET : '';
    settingsObj['app_platform_service_token'] = hasAppPlatformServiceToken ? MASKED_SECRET : '';
    settingsObj['app_platform_skip_tls'] = settingsObj['app_platform_skip_tls'] ?? 'true';
    settingsObj['app_platform_public_domain'] = settingsObj['app_platform_public_domain'] || process.env.APP_PLATFORM_PUBLIC_DOMAIN || 'app.masdikacloud.my.id';
    settingsObj['app_platform_public_ip'] = settingsObj['app_platform_public_ip'] || process.env.APP_PLATFORM_PUBLIC_IP || '206.237.98.230';
    settingsObj['app_platform_max_instances'] = settingsObj['app_platform_max_instances'] || '50';
    settingsObj['app_platform_max_cpu'] = settingsObj['app_platform_max_cpu'] || '8.0';
    settingsObj['app_platform_max_ram_gb'] = settingsObj['app_platform_max_ram_gb'] || '16';
    settingsObj['app_platform_max_disk_gb'] = settingsObj['app_platform_max_disk_gb'] || '96';

    // NAT VPS (Kubernetes API) Cluster Settings
    const hasNatVpsKubeconfig = Boolean(settingsObj['nat_vps_kubeconfig'] || process.env.NAT_VPS_KUBECONFIG);
    const hasNatVpsServiceToken = Boolean(settingsObj['nat_vps_service_token'] || process.env.NAT_VPS_SERVICE_TOKEN);
    settingsObj['nat_vps_enabled'] = settingsObj['nat_vps_enabled'] ?? 'true';
    settingsObj['nat_vps_auth_mode'] = settingsObj['nat_vps_auth_mode'] || 'KUBECONFIG';
    settingsObj['nat_vps_api_server'] = settingsObj['nat_vps_api_server'] || process.env.NAT_VPS_API_SERVER || 'https://192.168.79.24:6443';
    settingsObj['nat_vps_kubeconfig'] = hasNatVpsKubeconfig ? MASKED_SECRET : '';
    settingsObj['nat_vps_service_token'] = hasNatVpsServiceToken ? MASKED_SECRET : '';
    settingsObj['nat_vps_skip_tls'] = settingsObj['nat_vps_skip_tls'] ?? 'true';
    settingsObj['nat_vps_namespace'] = settingsObj['nat_vps_namespace'] || 'nat-vps';
    settingsObj['nat_vps_public_domain'] = settingsObj['nat_vps_public_domain'] || process.env.NAT_VPS_PUBLIC_DOMAIN || 'nat.masdika.id';
    settingsObj['nat_vps_public_ip'] = settingsObj['nat_vps_public_ip'] || process.env.NAT_VPS_PUBLIC_IP || '202.10.40.24';
    settingsObj['nat_vps_local_ip'] = settingsObj['nat_vps_local_ip'] || process.env.NAT_VPS_LOCAL_IP || '192.168.79.24';
    settingsObj['nat_vps_auto_capacity'] = settingsObj['nat_vps_auto_capacity'] ?? 'true';
    settingsObj['nat_vps_max_instances'] = settingsObj['nat_vps_max_instances'] || '80';
    settingsObj['nat_vps_max_cpu'] = settingsObj['nat_vps_max_cpu'] || '32.0';
    settingsObj['nat_vps_max_ram_gb'] = settingsObj['nat_vps_max_ram_gb'] || '31';
    settingsObj['nat_vps_max_disk_gb'] = settingsObj['nat_vps_max_disk_gb'] || '145';
    settingsObj['nat_vps_max_bandwidth_mbps'] = settingsObj['nat_vps_max_bandwidth_mbps'] || '300';
    const natVpsLiveCapacity = await getNatVpsLiveClusterCapacity().catch(() => null);

    // PowerDNS Authoritative & Resolver Settings
    const hasPowerDnsApiKey = Boolean(settingsObj['powerdns_api_key'] || process.env.POWERDNS_API_KEY);
    settingsObj['powerdns_enabled'] = settingsObj['powerdns_enabled'] ?? (process.env.POWERDNS_ENABLED ?? 'true');
    settingsObj['powerdns_api_url'] = settingsObj['powerdns_api_url'] || process.env.POWERDNS_API_URL || '';
    settingsObj['powerdns_api_key'] = hasPowerDnsApiKey ? MASKED_SECRET : '';
    settingsObj['powerdns_nameservers'] = settingsObj['powerdns_nameservers'] || process.env.POWERDNS_NAMESERVERS || '';
    settingsObj['powerdns_resolver'] = settingsObj['powerdns_resolver'] || process.env.POWERDNS_RESOLVER || '';
    settingsObj['powerdns_public_ip'] = settingsObj['powerdns_public_ip'] || process.env.POWERDNS_PUBLIC_IP || '';

    // KumoMTA SMTP & Dovecot Mail Control API Settings
    const hasSmtpApiKey = Boolean(settingsObj['smtp_api_key'] || process.env.SMTP_CONTROL_API_KEY);
    settingsObj['smtp_service_enabled'] = settingsObj['smtp_service_enabled'] ?? (process.env.SMTP_SERVICE_ENABLED ?? 'true');
    settingsObj['smtp_api_url'] = settingsObj['smtp_api_url'] || process.env.SMTP_CONTROL_API_URL || '';
    settingsObj['smtp_api_key'] = hasSmtpApiKey ? MASKED_SECRET : '';
    settingsObj['smtp_host'] = settingsObj['smtp_host'] || process.env.KUMO_SMTP_HOST || 'smtp.masdikacloud.my.id';
    settingsObj['smtp_port'] = settingsObj['smtp_port'] || process.env.KUMO_SMTP_PORT || '587';
    settingsObj['imap_host'] = settingsObj['imap_host'] || process.env.KUMO_IMAP_HOST || 'smtp.masdikacloud.my.id';
    settingsObj['imap_port'] = settingsObj['imap_port'] || process.env.KUMO_IMAP_PORT || '993';
    settingsObj['smtp_public_ip'] = settingsObj['smtp_public_ip'] || process.env.KUMO_PUBLIC_IP || '103.247.10.61';
    settingsObj['smtp_max_pool_gb'] = settingsObj['smtp_max_pool_gb'] || '500';

    // WhatsApp OTP Gateway (whatsmeow) Settings
    const hasWaGatewaySecret = Boolean(settingsObj['wa_gateway_secret'] || process.env.WA_GATEWAY_SECRET);
    settingsObj['wa_gateway_enabled'] = settingsObj['wa_gateway_enabled'] ?? (process.env.WA_GATEWAY_ENABLED ?? 'true');
    settingsObj['wa_gateway_url'] = settingsObj['wa_gateway_url'] || process.env.WA_GATEWAY_URL || 'http://192.168.79.23:30880';
    settingsObj['wa_gateway_secret'] = hasWaGatewaySecret ? MASKED_SECRET : '';

    return NextResponse.json({
      user: {
        name: decryptDeterministic(user?.name) || '',
        email: decryptDeterministic(user?.email) || '',
      },
      settings: settingsObj,
      natVpsLiveCapacity,
    });
  } catch (error) {
    console.error('Error fetching settings:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const auth = await requireAuth({ allowedRoles: ['ADMIN'] });
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });

  if (auth.impersonatedBy) {
    return NextResponse.json({ error: 'System settings cannot be modified during an impersonation session.' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const { name, email, bio, twoFactorEnabled, disable2FACode, profileImage, cv_url, setup2FA, verify2FA, social_facebook, social_twitter, social_linkedin, social_instagram, social_github, contact_email, contact_location, contact_phone, hero_title, hero_description, hero_typing_text, meta_description, meta_description_blog, meta_description_portfolio, meta_description_services, meta_description_opportunities, meta_description_resume, meta_description_contact, meta_description_community, meta_description_events, meta_description_vacancies, maintenance_mode, maintenance_message, vps_enabled, app_platform_enabled, cdn_enabled, promo_banner_image, promo_banner_url, promo_banner_active, tax_rate, rustfs_endpoint, rustfs_access_key, rustfs_secret_key, rustfs_bucket, rustfs_media_bucket, rustfs_ticket_bucket, rustfs_whatsapp_bucket, rustfs_enabled, managed_db_auth_mode, managed_db_api_server, managed_db_kubeconfig, managed_db_service_token, managed_db_skip_tls, managed_db_ca_cert, managed_db_public_domain, managed_db_public_ip, managed_db_pma_url, managed_db_pgadmin_url, managed_db_mongo_url, managed_app_auth_mode, managed_app_api_server, managed_app_kubeconfig, managed_app_service_token, managed_app_skip_tls, managed_app_ca_cert, managed_app_public_domain, managed_app_public_ip } = body;

    if (tax_rate !== undefined) {
      const parsedTax = Number(tax_rate);
      if (!Number.isFinite(parsedTax) || parsedTax < 0 || parsedTax > 100) {
        return NextResponse.json({ error: 'Tax rate must be between 0 and 100.' }, { status: 400 });
      }
    }

    // Update user
    const user = await prisma.user.findUnique({ where: { id: auth.userId } });
    if (user && (name !== undefined || email !== undefined)) {
      let nextEncryptedEmail: string | undefined;
      if (email !== undefined) {
        const normalizedEmail = String(email).toLowerCase().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
          return NextResponse.json({ error: 'Invalid email address format.' }, { status: 400 });
        }
        nextEncryptedEmail = encryptDeterministic(normalizedEmail);
        if (nextEncryptedEmail !== user.email) {
          const emailTaken = await prisma.user.findUnique({ where: { email: nextEncryptedEmail } });
          if (emailTaken && emailTaken.id !== user.id) {
            return NextResponse.json({ error: 'Email is already in use by another account.' }, { status: 400 });
          }
        }
      }
      await prisma.user.update({
        where: { id: user.id },
        data: {
          ...(name !== undefined && { name: encryptDeterministic(String(name).trim()) }),
          ...(nextEncryptedEmail !== undefined && { email: nextEncryptedEmail }),
        }
      });
    }

    // Update settings (bio and social links)
    const settingsToUpdate = [];
    if (bio !== undefined) settingsToUpdate.push({ key: 'bio', value: bio });
    if (social_facebook !== undefined) settingsToUpdate.push({ key: 'social_facebook', value: social_facebook });
    if (social_twitter !== undefined) settingsToUpdate.push({ key: 'social_twitter', value: social_twitter });
    if (social_linkedin !== undefined) settingsToUpdate.push({ key: 'social_linkedin', value: social_linkedin });
    if (social_instagram !== undefined) settingsToUpdate.push({ key: 'social_instagram', value: social_instagram });
    if (social_github !== undefined) settingsToUpdate.push({ key: 'social_github', value: social_github });
    if (contact_email !== undefined) settingsToUpdate.push({ key: 'contact_email', value: contact_email });
    if (contact_location !== undefined) settingsToUpdate.push({ key: 'contact_location', value: contact_location });
    if (contact_phone !== undefined) settingsToUpdate.push({ key: 'contact_phone', value: contact_phone });
    if (hero_title !== undefined) settingsToUpdate.push({ key: 'hero_title', value: hero_title });
    if (hero_description !== undefined) settingsToUpdate.push({ key: 'hero_description', value: hero_description });
    if (hero_typing_text !== undefined) settingsToUpdate.push({ key: 'hero_typing_text', value: hero_typing_text });
    if (meta_description !== undefined) settingsToUpdate.push({ key: 'meta_description', value: meta_description });
    if (meta_description_blog !== undefined) settingsToUpdate.push({ key: 'meta_description_blog', value: meta_description_blog });
    if (meta_description_portfolio !== undefined) settingsToUpdate.push({ key: 'meta_description_portfolio', value: meta_description_portfolio });
    if (meta_description_services !== undefined) settingsToUpdate.push({ key: 'meta_description_services', value: meta_description_services });
    if (meta_description_opportunities !== undefined) settingsToUpdate.push({ key: 'meta_description_opportunities', value: meta_description_opportunities });
    if (meta_description_resume !== undefined) settingsToUpdate.push({ key: 'meta_description_resume', value: meta_description_resume });
    if (meta_description_contact !== undefined) settingsToUpdate.push({ key: 'meta_description_contact', value: meta_description_contact });
    if (meta_description_community !== undefined) settingsToUpdate.push({ key: 'meta_description_community', value: meta_description_community });
    if (meta_description_events !== undefined) settingsToUpdate.push({ key: 'meta_description_events', value: meta_description_events });
    if (meta_description_vacancies !== undefined) settingsToUpdate.push({ key: 'meta_description_vacancies', value: meta_description_vacancies });
    if (cv_url !== undefined) settingsToUpdate.push({ key: 'cv_url', value: cv_url });
    if (maintenance_mode !== undefined) settingsToUpdate.push({ key: 'maintenance_mode', value: String(maintenance_mode) });
    if (maintenance_message !== undefined) settingsToUpdate.push({ key: 'maintenance_message', value: maintenance_message });
    for (const serviceKey of SERVICE_SETTING_KEYS) {
      if (body[serviceKey] !== undefined) {
        settingsToUpdate.push({ key: serviceKey, value: String(body[serviceKey]) });
      }
    }
    if (body.nat_vps_enabled !== undefined) {
      settingsToUpdate.push({ key: 'nat_vps_enabled', value: String(body.nat_vps_enabled) });
    }
    if (promo_banner_image !== undefined) settingsToUpdate.push({ key: 'promo_banner_image', value: promo_banner_image });
    if (promo_banner_url !== undefined) settingsToUpdate.push({ key: 'promo_banner_url', value: promo_banner_url });
    if (promo_banner_active !== undefined) settingsToUpdate.push({ key: 'promo_banner_active', value: String(promo_banner_active) });
    if (tax_rate !== undefined) settingsToUpdate.push({ key: 'tax_rate', value: String(tax_rate) });
    if (rustfs_endpoint !== undefined) settingsToUpdate.push({ key: 'rustfs_endpoint', value: String(rustfs_endpoint) });
    if (rustfs_access_key !== undefined) settingsToUpdate.push({ key: 'rustfs_access_key', value: String(rustfs_access_key) });
    if (rustfs_secret_key !== undefined && rustfs_secret_key !== MASKED_SECRET) {
      settingsToUpdate.push({ key: 'rustfs_secret_key', value: String(rustfs_secret_key) });
    }
    if (rustfs_bucket !== undefined) settingsToUpdate.push({ key: 'rustfs_bucket', value: String(rustfs_bucket) });
    if (rustfs_media_bucket !== undefined) settingsToUpdate.push({ key: 'rustfs_media_bucket', value: String(rustfs_media_bucket) });
    if (rustfs_ticket_bucket !== undefined) settingsToUpdate.push({ key: 'rustfs_ticket_bucket', value: String(rustfs_ticket_bucket) });
    if (rustfs_whatsapp_bucket !== undefined) settingsToUpdate.push({ key: 'rustfs_whatsapp_bucket', value: String(rustfs_whatsapp_bucket) });
    if (rustfs_enabled !== undefined) settingsToUpdate.push({ key: 'rustfs_enabled', value: String(rustfs_enabled) });

    // Customer RustFS (File CDN & Object Storage) Settings
    const {
      customer_rustfs_enabled,
      customer_rustfs_endpoint,
      customer_rustfs_public_endpoint,
      customer_rustfs_console_url,
      customer_rustfs_access_key,
      customer_rustfs_secret_key,
      customer_rustfs_cdn_bucket_prefix,
      object_storage_enabled,
      object_storage_rate_per_gb,
    } = body;

    if (customer_rustfs_enabled !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_enabled', value: String(customer_rustfs_enabled) });
    if (customer_rustfs_endpoint !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_endpoint', value: String(customer_rustfs_endpoint).trim().replace(/\/+$/, '') });
    if (customer_rustfs_public_endpoint !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_public_endpoint', value: String(customer_rustfs_public_endpoint).trim().replace(/\/+$/, '') });
    if (customer_rustfs_console_url !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_console_url', value: String(customer_rustfs_console_url).trim().replace(/\/+$/, '') });
    if (customer_rustfs_access_key !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_access_key', value: String(customer_rustfs_access_key).trim() });
    if (customer_rustfs_secret_key !== undefined && customer_rustfs_secret_key !== MASKED_SECRET) {
      settingsToUpdate.push({ key: 'customer_rustfs_secret_key', value: String(customer_rustfs_secret_key).trim() });
    }
    if (customer_rustfs_cdn_bucket_prefix !== undefined) settingsToUpdate.push({ key: 'customer_rustfs_cdn_bucket_prefix', value: String(customer_rustfs_cdn_bucket_prefix).trim().toLowerCase() || 'masdika-cdn-u' });
    if (object_storage_enabled !== undefined) settingsToUpdate.push({ key: 'object_storage_enabled', value: String(object_storage_enabled) });
    if (object_storage_rate_per_gb !== undefined) settingsToUpdate.push({ key: 'object_storage_rate_per_gb', value: String(Math.max(1, Number(object_storage_rate_per_gb) || 500)) });

    // Managed Database (Kubernetes API) Cluster Settings
    if (managed_db_auth_mode !== undefined) settingsToUpdate.push({ key: 'managed_db_auth_mode', value: String(managed_db_auth_mode).trim() });
    if (managed_db_api_server !== undefined) settingsToUpdate.push({ key: 'managed_db_api_server', value: String(managed_db_api_server).trim() });
    if (managed_db_kubeconfig !== undefined && managed_db_kubeconfig !== MASKED_SECRET && String(managed_db_kubeconfig).trim() !== '') {
      settingsToUpdate.push({ key: 'managed_db_kubeconfig', value: encryptDeterministic(String(managed_db_kubeconfig).trim()) });
    }
    if (managed_db_service_token !== undefined && managed_db_service_token !== MASKED_SECRET && String(managed_db_service_token).trim() !== '') {
      settingsToUpdate.push({ key: 'managed_db_service_token', value: encryptDeterministic(String(managed_db_service_token).trim()) });
    }
    if (managed_db_skip_tls !== undefined) settingsToUpdate.push({ key: 'managed_db_skip_tls', value: String(managed_db_skip_tls) });
    if (managed_db_ca_cert !== undefined) settingsToUpdate.push({ key: 'managed_db_ca_cert', value: String(managed_db_ca_cert).trim() });
    if (managed_db_public_domain !== undefined) settingsToUpdate.push({ key: 'managed_db_public_domain', value: String(managed_db_public_domain).trim() });
    if (managed_db_public_ip !== undefined) settingsToUpdate.push({ key: 'managed_db_public_ip', value: String(managed_db_public_ip).trim() });
    if (managed_db_pma_url !== undefined) settingsToUpdate.push({ key: 'managed_db_pma_url', value: String(managed_db_pma_url).trim() });
    if (managed_db_pgadmin_url !== undefined) settingsToUpdate.push({ key: 'managed_db_pgadmin_url', value: String(managed_db_pgadmin_url).trim() });
    if (managed_db_mongo_url !== undefined) settingsToUpdate.push({ key: 'managed_db_mongo_url', value: String(managed_db_mongo_url).trim() });

    // Managed Apps (Kubernetes API) Cluster Settings
    if (managed_app_auth_mode !== undefined) settingsToUpdate.push({ key: 'managed_app_auth_mode', value: String(managed_app_auth_mode).trim() });
    if (managed_app_api_server !== undefined) settingsToUpdate.push({ key: 'managed_app_api_server', value: String(managed_app_api_server).trim() });
    if (managed_app_kubeconfig !== undefined && managed_app_kubeconfig !== MASKED_SECRET && String(managed_app_kubeconfig).trim() !== '') {
      settingsToUpdate.push({ key: 'managed_app_kubeconfig', value: encryptDeterministic(String(managed_app_kubeconfig).trim()) });
    }
    if (managed_app_service_token !== undefined && managed_app_service_token !== MASKED_SECRET && String(managed_app_service_token).trim() !== '') {
      settingsToUpdate.push({ key: 'managed_app_service_token', value: encryptDeterministic(String(managed_app_service_token).trim()) });
    }
    if (managed_app_skip_tls !== undefined) settingsToUpdate.push({ key: 'managed_app_skip_tls', value: String(managed_app_skip_tls) });
    if (managed_app_ca_cert !== undefined) settingsToUpdate.push({ key: 'managed_app_ca_cert', value: String(managed_app_ca_cert).trim() });
    if (managed_app_public_domain !== undefined) settingsToUpdate.push({ key: 'managed_app_public_domain', value: String(managed_app_public_domain).trim() });
    if (managed_app_public_ip !== undefined) settingsToUpdate.push({ key: 'managed_app_public_ip', value: String(managed_app_public_ip).trim() });

    // Cloud Apps (Kubernetes API) Cluster Settings
    const {
      app_platform_auth_mode,
      app_platform_api_server,
      app_platform_kubeconfig,
      app_platform_service_token,
      app_platform_skip_tls,
      app_platform_public_domain,
      app_platform_public_ip,
      app_platform_max_instances,
      app_platform_max_cpu,
      app_platform_max_ram_gb,
      app_platform_max_disk_gb,
    } = body;

    if (app_platform_auth_mode !== undefined) settingsToUpdate.push({ key: 'app_platform_auth_mode', value: String(app_platform_auth_mode).trim() });
    if (app_platform_api_server !== undefined) settingsToUpdate.push({ key: 'app_platform_api_server', value: String(app_platform_api_server).trim() });
    if (app_platform_kubeconfig !== undefined && app_platform_kubeconfig !== MASKED_SECRET && String(app_platform_kubeconfig).trim() !== '') {
      settingsToUpdate.push({ key: 'app_platform_kubeconfig', value: encryptDeterministic(String(app_platform_kubeconfig).trim()) });
    }
    if (app_platform_service_token !== undefined && app_platform_service_token !== MASKED_SECRET && String(app_platform_service_token).trim() !== '') {
      settingsToUpdate.push({ key: 'app_platform_service_token', value: encryptDeterministic(String(app_platform_service_token).trim()) });
    }
    if (app_platform_skip_tls !== undefined) settingsToUpdate.push({ key: 'app_platform_skip_tls', value: String(app_platform_skip_tls) });
    if (app_platform_public_domain !== undefined) settingsToUpdate.push({ key: 'app_platform_public_domain', value: String(app_platform_public_domain).trim() });
    if (app_platform_public_ip !== undefined) settingsToUpdate.push({ key: 'app_platform_public_ip', value: String(app_platform_public_ip).trim() });
    if (app_platform_max_instances !== undefined) settingsToUpdate.push({ key: 'app_platform_max_instances', value: String(app_platform_max_instances).trim() });
    if (app_platform_max_cpu !== undefined) settingsToUpdate.push({ key: 'app_platform_max_cpu', value: String(app_platform_max_cpu).trim() });
    if (app_platform_max_ram_gb !== undefined) settingsToUpdate.push({ key: 'app_platform_max_ram_gb', value: String(app_platform_max_ram_gb).trim() });
    if (app_platform_max_disk_gb !== undefined) settingsToUpdate.push({ key: 'app_platform_max_disk_gb', value: String(app_platform_max_disk_gb).trim() });

    // NAT VPS (Kubernetes API) Cluster Settings
    const {
      nat_vps_auth_mode,
      nat_vps_api_server,
      nat_vps_kubeconfig,
      nat_vps_service_token,
      nat_vps_skip_tls,
      nat_vps_namespace,
      nat_vps_public_domain,
      nat_vps_public_ip,
      nat_vps_local_ip,
      nat_vps_max_instances,
      nat_vps_max_cpu,
      nat_vps_max_ram_gb,
      nat_vps_max_disk_gb,
      nat_vps_max_bandwidth_mbps,
    } = body;

    if (nat_vps_auth_mode !== undefined) settingsToUpdate.push({ key: 'nat_vps_auth_mode', value: String(nat_vps_auth_mode).trim() });
    if (nat_vps_api_server !== undefined) settingsToUpdate.push({ key: 'nat_vps_api_server', value: String(nat_vps_api_server).trim() });
    if (nat_vps_kubeconfig !== undefined && nat_vps_kubeconfig !== MASKED_SECRET && String(nat_vps_kubeconfig).trim() !== '') {
      settingsToUpdate.push({ key: 'nat_vps_kubeconfig', value: encryptDeterministic(String(nat_vps_kubeconfig).trim()) });
    }
    if (nat_vps_service_token !== undefined && nat_vps_service_token !== MASKED_SECRET && String(nat_vps_service_token).trim() !== '') {
      settingsToUpdate.push({ key: 'nat_vps_service_token', value: encryptDeterministic(String(nat_vps_service_token).trim()) });
    }
    if (nat_vps_skip_tls !== undefined) settingsToUpdate.push({ key: 'nat_vps_skip_tls', value: String(nat_vps_skip_tls) });
    if (nat_vps_namespace !== undefined) settingsToUpdate.push({ key: 'nat_vps_namespace', value: String(nat_vps_namespace).trim() });
    if (nat_vps_public_domain !== undefined) settingsToUpdate.push({ key: 'nat_vps_public_domain', value: String(nat_vps_public_domain).trim() });
    if (nat_vps_public_ip !== undefined) settingsToUpdate.push({ key: 'nat_vps_public_ip', value: String(nat_vps_public_ip).trim() });
    if (nat_vps_local_ip !== undefined) settingsToUpdate.push({ key: 'nat_vps_local_ip', value: String(nat_vps_local_ip).trim() });
    if (nat_vps_max_instances !== undefined) settingsToUpdate.push({ key: 'nat_vps_max_instances', value: String(nat_vps_max_instances).trim() });
    if (nat_vps_max_cpu !== undefined) settingsToUpdate.push({ key: 'nat_vps_max_cpu', value: String(nat_vps_max_cpu).trim() });
    if (nat_vps_max_ram_gb !== undefined) settingsToUpdate.push({ key: 'nat_vps_max_ram_gb', value: String(nat_vps_max_ram_gb).trim() });
    if (nat_vps_max_disk_gb !== undefined) settingsToUpdate.push({ key: 'nat_vps_max_disk_gb', value: String(nat_vps_max_disk_gb).trim() });
    if (nat_vps_max_bandwidth_mbps !== undefined) settingsToUpdate.push({ key: 'nat_vps_max_bandwidth_mbps', value: String(nat_vps_max_bandwidth_mbps).trim() });

    // PowerDNS Authoritative & Resolver Settings
    const {
      powerdns_enabled,
      powerdns_api_url,
      powerdns_api_key,
      powerdns_nameservers,
      powerdns_resolver,
      powerdns_public_ip,
    } = body;

    if (powerdns_enabled !== undefined) settingsToUpdate.push({ key: 'powerdns_enabled', value: String(powerdns_enabled) });
    if (powerdns_api_url !== undefined) settingsToUpdate.push({ key: 'powerdns_api_url', value: String(powerdns_api_url).trim().replace(/\/+$/, '') });
    if (powerdns_api_key !== undefined && powerdns_api_key !== MASKED_SECRET && String(powerdns_api_key).trim() !== '') {
      settingsToUpdate.push({ key: 'powerdns_api_key', value: encryptDeterministic(String(powerdns_api_key).trim()) });
    }
    if (powerdns_nameservers !== undefined) settingsToUpdate.push({ key: 'powerdns_nameservers', value: String(powerdns_nameservers).trim().toLowerCase() });
    if (powerdns_resolver !== undefined) settingsToUpdate.push({ key: 'powerdns_resolver', value: String(powerdns_resolver).trim().toLowerCase() });
    if (powerdns_public_ip !== undefined) settingsToUpdate.push({ key: 'powerdns_public_ip', value: String(powerdns_public_ip).trim() });

    // KumoMTA SMTP & Dovecot Mail Control API Settings
    const {
      smtp_service_enabled,
      email_smtp_enabled,
      smtp_api_url,
      smtp_api_key,
      smtp_host,
      smtp_port,
      imap_host,
      imap_port,
      smtp_public_ip,
      smtp_max_pool_gb,
    } = body;

    if (smtp_service_enabled !== undefined) settingsToUpdate.push({ key: 'smtp_service_enabled', value: String(smtp_service_enabled) });
    if (email_smtp_enabled !== undefined) settingsToUpdate.push({ key: 'email_smtp_enabled', value: String(email_smtp_enabled) });
    if (smtp_api_url !== undefined) settingsToUpdate.push({ key: 'smtp_api_url', value: String(smtp_api_url).trim().replace(/\/+$/, '') });
    if (smtp_api_key !== undefined && smtp_api_key !== MASKED_SECRET && String(smtp_api_key).trim() !== '') {
      settingsToUpdate.push({ key: 'smtp_api_key', value: encryptDeterministic(String(smtp_api_key).trim()) });
    }
    if (smtp_host !== undefined) settingsToUpdate.push({ key: 'smtp_host', value: String(smtp_host).trim().toLowerCase() });
    if (smtp_port !== undefined) settingsToUpdate.push({ key: 'smtp_port', value: String(smtp_port).trim() });
    if (imap_host !== undefined) settingsToUpdate.push({ key: 'imap_host', value: String(imap_host).trim().toLowerCase() });
    if (imap_port !== undefined) settingsToUpdate.push({ key: 'imap_port', value: String(imap_port).trim() });
    if (smtp_public_ip !== undefined) settingsToUpdate.push({ key: 'smtp_public_ip', value: String(smtp_public_ip).trim() });
    if (smtp_max_pool_gb !== undefined) settingsToUpdate.push({ key: 'smtp_max_pool_gb', value: String(Math.max(10, Number(smtp_max_pool_gb) || 500)) });

    // WhatsApp OTP Gateway (whatsmeow) Settings
    const {
      wa_gateway_enabled,
      wa_gateway_url,
      wa_gateway_secret,
    } = body;

    if (wa_gateway_enabled !== undefined) settingsToUpdate.push({ key: 'wa_gateway_enabled', value: String(wa_gateway_enabled) });
    if (wa_gateway_url !== undefined) settingsToUpdate.push({ key: 'wa_gateway_url', value: String(wa_gateway_url).trim().replace(/\/+$/, '') });
    if (wa_gateway_secret !== undefined && wa_gateway_secret !== MASKED_SECRET && String(wa_gateway_secret).trim() !== '') {
      settingsToUpdate.push({ key: 'wa_gateway_secret', value: encryptDeterministic(String(wa_gateway_secret).trim()) });
    }

    // SSRF & Kubeconfig exec-plugin pre-flight validation before persisting settings
    try {
      const endpointChecks: Array<[unknown, string]> = [
        [rustfs_endpoint, 'RustFS Endpoint'],
        [customer_rustfs_endpoint, 'Customer RustFS Endpoint'],
        [managed_db_api_server, 'Managed DB API Server'],
        [managed_app_api_server, 'Managed App API Server'],
        [app_platform_api_server, 'Cloud Apps API Server'],
        [powerdns_api_url, 'PowerDNS API URL'],
        [smtp_api_url, 'KumoMTA Control API URL'],
        [wa_gateway_url, 'WhatsApp Gateway URL'],
      ];
      for (const [val, label] of endpointChecks) {
        if (val !== undefined && String(val).trim() !== '') {
          await validateClusterOrStorageEndpoint(String(val).trim().replace(/\/+$/, ''), label);
        }
      }
      if (managed_db_kubeconfig !== undefined && managed_db_kubeconfig !== MASKED_SECRET && String(managed_db_kubeconfig).trim() !== '') {
        await validateSafeKubeConfig(String(managed_db_kubeconfig).trim(), 'Managed DB Kubeconfig');
      }
      if (managed_app_kubeconfig !== undefined && managed_app_kubeconfig !== MASKED_SECRET && String(managed_app_kubeconfig).trim() !== '') {
        await validateSafeKubeConfig(String(managed_app_kubeconfig).trim(), 'Managed App Kubeconfig');
      }
      if (app_platform_kubeconfig !== undefined && app_platform_kubeconfig !== MASKED_SECRET && String(app_platform_kubeconfig).trim() !== '') {
        await validateSafeKubeConfig(String(app_platform_kubeconfig).trim(), 'Cloud Apps Kubeconfig');
      }
      if (nat_vps_kubeconfig !== undefined && nat_vps_kubeconfig !== MASKED_SECRET && String(nat_vps_kubeconfig).trim() !== '') {
        await validateSafeKubeConfig(String(nat_vps_kubeconfig).trim(), 'NAT VPS Kubeconfig');
      }
    } catch (validationErr: any) {
      return NextResponse.json({ error: validationErr?.message || 'Invalid endpoint or kubeconfig configuration.' }, { status: 400 });
    }

    for (const setting of settingsToUpdate) {
      await prisma.setting.upsert({
        where: { key: setting.key },
        update: { value: setting.value },
        create: { key: setting.key, value: setting.value }
      });
    }

    invalidateRustFSCache();
    invalidateCustomerRustFSCache();
    invalidateK8sClusterConfigCache();
    await invalidatePublicSettingsCache();
    invalidatePowerDnsCache();
    invalidateWaGatewayCache();
    invalidateSmtpConfigCache();
    try {
      revalidatePath('/', 'layout');
    } catch {}

    // Update profile image
    if (profileImage !== undefined) {
      let finalImagePath = profileImage;
      
      const existingSetting = await prisma.setting.findUnique({ where: { key: 'profileImage' } });
      const oldImagePath = existingSetting?.value || '';

      if (profileImage.startsWith('data:image/')) {
        const matches = profileImage.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i);
        if (!matches || matches.length !== 3) {
          return NextResponse.json({ error: 'Format gambar profil tidak didukung (hanya JPG, PNG, WebP, GIF).' }, { status: 400 });
        }
        const buffer = Buffer.from(matches[2], 'base64');
        if (buffer.length > 5 * 1024 * 1024) {
          return NextResponse.json({ error: 'Ukuran gambar profil maksimal 5MB.' }, { status: 400 });
        }

        const { validateRealImageBuffer } = await import('@/lib/upload-security');
        const imgCheck = await validateRealImageBuffer(buffer, { maxWidth: 8000, maxHeight: 8000 });
        if (!imgCheck.valid) {
          return NextResponse.json({ error: imgCheck.error || 'File gambar profil tidak valid.' }, { status: 400 });
        }

        const fileName = `avatar-${Date.now()}.webp`;
        const uploadDir = getUploadsDir('avatars');

        if (!fs.existsSync(uploadDir)) {
          fs.mkdirSync(uploadDir, { recursive: true });
        }

        const filePath = path.join(uploadDir, fileName);

        // Optimize image using sharp (dynamic import to fix Turbopack build error)
        const sharpModule = await import('sharp');
        const sharp = sharpModule.default || sharpModule;

        const optimizedBuffer = await sharp(buffer, { failOn: 'error' })
          .rotate()
          .resize(800, undefined, {
            withoutEnlargement: true,
            fit: 'inside',
          })
          .webp({ quality: 80 })
          .toBuffer();

        fs.writeFileSync(filePath, optimizedBuffer, { mode: 0o644 });

        try {
          const { uploadPublicUploadToRustFS } = await import('@/lib/rustfs');
          await uploadPublicUploadToRustFS(`avatars/${fileName}`, optimizedBuffer, 'image/webp');
        } catch (rustErr) {
          console.error('[Admin Profile Image] RustFS upload error:', rustErr);
        }

        finalImagePath = `/uploads/avatars/${fileName}`;
      } else if (profileImage !== '' && !profileImage.startsWith('/uploads/') && !profileImage.startsWith('https://')) {
        return NextResponse.json({ error: 'URL gambar profil tidak valid.' }, { status: 400 });
      }
      if ((profileImage === '' || profileImage.startsWith('data:image/')) && oldImagePath.startsWith('/uploads/')) {
        try {
          const safeFilename = path.basename(oldImagePath);
          // If the old path starts with /uploads/avatars/, we must handle the path correctly.
          // FIX: Prevent directory traversal by strictly joining with safeFilename
          const oldFileAbsolutePath = getUploadsDir('avatars', safeFilename);
          if (fs.existsSync(oldFileAbsolutePath)) {
            fs.unlinkSync(oldFileAbsolutePath);
          }
          try {
            const { deletePublicUploadFromRustFS } = await import('@/lib/rustfs');
            await deletePublicUploadFromRustFS(`avatars/${safeFilename}`);
          } catch {}
        } catch (e) {
          console.error("Failed to delete old profile image:", e);
        }
      }

      await prisma.setting.upsert({
        where: { key: 'profileImage' },
        update: { value: finalImagePath },
        create: { key: 'profileImage', value: finalImagePath }
      });
    }

    // Handle 2FA Setup
    if (setup2FA) {
      const existingEnabled = await prisma.setting.findUnique({ where: { key: 'twoFactorEnabled' } });
      if (existingEnabled?.value === 'true') {
        return NextResponse.json({ error: '2FA is already enabled. Disable it first before generating a new secret.' }, { status: 400 });
      }
      const secret = generateSecret();
      await prisma.setting.upsert({
        where: { key: 'twoFactorSecret' },
        update: { value: secret },
        create: { key: 'twoFactorSecret', value: secret }
      });
      const issuer = `${process.env.SMTP_FROM_NAME || 'Masdika.ID'} Admin`;
      const accountName = email || decryptDeterministic(user?.email) || 'admin@masdika.dev';
      const otpauthUrl = generateURI({
        issuer,
        label: accountName,
        secret
      });
      return NextResponse.json({ success: true, otpauthUrl, secret });
    }

    // Handle 2FA Verify
    if (verify2FA) {
      if (!(await checkRateLimit('ADMIN_2FA_SETTINGS', String(auth.userId), 8, 300))) {
        return NextResponse.json({ error: 'Too many verification attempts. Please wait a few minutes.' }, { status: 429 });
      }
      const secretSetting = await prisma.setting.findUnique({ where: { key: 'twoFactorSecret' } });
      if (!secretSetting) return NextResponse.json({ error: 'No secret found' }, { status: 400 });
      
      try {
        const tokenString = String(verify2FA).trim();
        if (!/^\d{6}$/.test(tokenString)) {
          return NextResponse.json({ error: 'Invalid verification code' }, { status: 400 });
        }
        const result = await verify({ token: tokenString, secret: secretSetting.value });
        if (result.valid) {
          await prisma.setting.upsert({
            where: { key: 'twoFactorEnabled' },
            update: { value: 'true' },
            create: { key: 'twoFactorEnabled', value: 'true' }
          });
          return NextResponse.json({ success: true });
        } else {
          return NextResponse.json({ error: 'Invalid verification code' }, { status: 400 });
        }
      } catch (err) {
        return NextResponse.json({ error: 'Verification failed' }, { status: 400 });
      }
    }

    // Handle 2FA Disable (requires valid TOTP code if 2FA is currently active)
    if (twoFactorEnabled === false) {
      const existingEnabled = await prisma.setting.findUnique({ where: { key: 'twoFactorEnabled' } });
      if (existingEnabled?.value === 'true') {
        if (!(await checkRateLimit('ADMIN_2FA_SETTINGS', String(auth.userId), 8, 300))) {
          return NextResponse.json({ error: 'Too many verification attempts. Please wait a few minutes.' }, { status: 429 });
        }
        const tokenString = typeof disable2FACode === 'string' || typeof disable2FACode === 'number' ? String(disable2FACode).trim() : '';
        if (!/^\d{6}$/.test(tokenString)) {
          return NextResponse.json({ error: 'A valid 6-digit authenticator code is required to disable 2FA.' }, { status: 400 });
        }
        const secretSetting = await prisma.setting.findUnique({ where: { key: 'twoFactorSecret' } });
        if (!secretSetting?.value) {
          return NextResponse.json({ error: '2FA secret not found.' }, { status: 400 });
        }
        const verifyRes = await verify({ token: tokenString, secret: secretSetting.value });
        if (!verifyRes.valid) {
          return NextResponse.json({ error: 'Invalid 2FA verification code.' }, { status: 400 });
        }
        await prisma.setting.upsert({
          where: { key: 'twoFactorEnabled' },
          update: { value: 'false' },
          create: { key: 'twoFactorEnabled', value: 'false' }
        });
        await prisma.setting.deleteMany({ where: { key: 'twoFactorSecret' } });
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error updating settings:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
