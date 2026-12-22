import { getBaseUrl } from "../hackatime";

export interface EmailTemplate {
  subject: string;
  html: string;
  text: string;
}

function esc(value: string | null | undefined): string {
  return (value ?? "")
    .toString()
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function appBaseUrl(): string {
  return getBaseUrl();
}

export function generateOrderCreatedEmail(order: {
  id: string;
  recipientName: string | null;
  recipientToken: string;
  yswsName: string;
  orgName: string;
}): EmailTemplate {
  const base = appBaseUrl();
  const trackingUrl = `${base}/track/${encodeURIComponent(order.recipientToken)}`;
  const recipientUrl = `${base}/recipient/${encodeURIComponent(order.recipientToken)}`;

  return {
    subject: `Your Hack Club Passport order from ${order.yswsName}`,
    html: `
      <h1>Passport Order Created</h1>
      <p>Hi ${esc(order.recipientName ?? "there")},</p>
      <p>A passport order has been created for you by <strong>${esc(order.yswsName)}</strong> (${esc(order.orgName)}).</p>
      <p>Please complete your details at: <a href="${esc(recipientUrl)}">${esc(recipientUrl)}</a></p>
      <p>Track your order at: <a href="${esc(trackingUrl)}">${esc(trackingUrl)}</a></p>
      <hr>
      <p><small>Order ID: ${esc(order.id)}</small></p>
    `,
    text: `
Passport Order Created

Hi ${order.recipientName ?? "there"},

A passport order has been created for you by ${order.yswsName} (${order.orgName}).

Please complete your details at: ${recipientUrl}

Track your order at: ${trackingUrl}

Order ID: ${order.id}
    `,
  };
}

export function generateDetailsReceivedEmail(order: {
  id: string;
  recipientName: string | null;
  recipientToken: string;
  yswsName: string;
}): EmailTemplate {
  const trackingUrl = `${appBaseUrl()}/track/${encodeURIComponent(order.recipientToken)}`;

  return {
    subject: `Passport details received - ${order.yswsName}`,
    html: `
      <h1>Details Received</h1>
      <p>Hi ${esc(order.recipientName ?? "there")},</p>
      <p>We've received your details and your passport is now being prepared.</p>
      <p>Track your order at: <a href="${esc(trackingUrl)}">${esc(trackingUrl)}</a></p>
      <hr>
      <p><small>Order ID: ${esc(order.id)}</small></p>
    `,
    text: `
Details Received

Hi ${order.recipientName ?? "there"},

We've received your details and your passport is now being prepared.

Track your order at: ${trackingUrl}

Order ID: ${order.id}
    `,
  };
}

export function generateShippedEmail(order: {
  id: string;
  recipientName: string | null;
  recipientToken: string;
  trackingNumber: string;
  carrier: string;
}): EmailTemplate {
  const trackingUrl = `${appBaseUrl()}/track/${encodeURIComponent(order.recipientToken)}`;

  return {
    subject: `Your passport has shipped!`,
    html: `
      <h1>Your Passport Has Shipped</h1>
      <p>Hi ${esc(order.recipientName ?? "there")},</p>
      <p>Your Hack Club Passport has been shipped via <strong>${esc(order.carrier)}</strong>.</p>
      <p>Tracking number: <strong>${esc(order.trackingNumber)}</strong></p>
      <p>Track your shipment at: <a href="${esc(trackingUrl)}">${esc(trackingUrl)}</a></p>
      <hr>
      <p><small>Order ID: ${esc(order.id)}</small></p>
    `,
    text: `
Your Passport Has Shipped

Hi ${order.recipientName ?? "there"},

Your Hack Club Passport has been shipped via ${order.carrier}.

Tracking number: ${order.trackingNumber}

Track your shipment at: ${trackingUrl}

Order ID: ${order.id}
    `,
  };
}

export function generateDeliveredEmail(order: {
  id: string;
  recipientName: string | null;
  recipientToken: string;
}): EmailTemplate {
  const trackingUrl = `${appBaseUrl()}/track/${encodeURIComponent(order.recipientToken)}`;

  return {
    subject: `Your passport has been delivered!`,
    html: `
      <h1>Delivered!</h1>
      <p>Hi ${esc(order.recipientName ?? "there")},</p>
      <p>Your Hack Club Passport has been delivered.</p>
      <p>View details at: <a href="${esc(trackingUrl)}">${esc(trackingUrl)}</a></p>
      <hr>
      <p><small>Order ID: ${esc(order.id)}</small></p>
    `,
    text: `
Delivered!

Hi ${order.recipientName ?? "there"},

Your Hack Club Passport has been delivered.

View details at: ${trackingUrl}

Order ID: ${order.id}
    `,
  };
}
