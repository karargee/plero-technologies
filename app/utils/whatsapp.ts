/**
 * Build a WhatsApp link, adding a pre-written message when the link supports it.
 * - Number links (https://wa.me/2348012345678) → adds ?text=…
 * - WhatsApp Business message links (https://wa.me/message/ABC123) don't accept a
 *   pre-written message, so they're returned unchanged and still open the chat.
 */
export function whatsappLink(base: string, text?: string) {
  const link = (base || '').trim()
  if (!text || !link || /\/message\//i.test(link)) return link
  return `${link}${link.includes('?') ? '&' : '?'}text=${encodeURIComponent(text)}`
}

/** tel: link that works from anywhere: Nigerian 0XXXXXXXXXX → +234XXXXXXXXXX. */
export function telLink(phone: string) {
  let d = (phone || '').replace(/[^\d+]/g, '')
  if (/^0\d{10}$/.test(d)) d = `+234${d.slice(1)}`
  else if (/^234\d{10}$/.test(d)) d = `+${d}`
  return `tel:${d}`
}
