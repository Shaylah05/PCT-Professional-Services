'use strict';

// Single browser and server contract. Package this exact file with both handlers.
(function (root) {
  const version = 'pct-service-sms-2026-12-20-v1';
  const wording = 'I agree to receive service-related text messages from PCT Professional Services LLC at the mobile number I provide. These texts may include reminders, notifications, and customer support. Enrollment is optional and is not a condition of service. Message frequency varies. Message and data rates may apply. Reply STOP to unsubscribe or HELP for assistance. PCT does not sell or share mobile information for promotional or marketing purposes.';
  const privacy = '/privacy/#sms', terms = '/terms/#sms';
  const phoneError = 'Enter a valid 10-digit U.S. mobile number.';

  function normalizePhone(value) {
    const raw = typeof value === 'string' ? value.trim() : '';
    if (raw.length > 24 || !/^(?:\+?1[ .-]?)?(?:\([2-9]\d{2}\)|[2-9]\d{2})[ .-]?[2-9]\d{2}[ .-]?\d{4}$/.test(raw)) return '';
    return '+1' + raw.replace(/\D/g, '').slice(-10);
  }

  function payload(state) {
    const number = normalizePhone(state.phone);
    const yes = state.consentSms === true && !!number && normalizePhone(state.consentSmsPhone) === number;
    return {consentContact:state.consentContact === true, smsServiceOptIn:yes,
      smsServiceConsentPhone:yes ? number : '', smsServiceConsentVersion:version};
  }

  function numberChanged(scope, state, value) {
    if (state.consentSms && normalizePhone(value) !== state.consentSmsPhone) {
      state.consentSms = false;
      state.consentSmsPhone = '';
      scope.querySelectorAll('[data-consent="sms"]').forEach(box => { box.checked = false; });
    }
  }

  function bind(scope, state) {
    state.consentSms = false;
    state.consentSmsPhone = '';
    const phones = scope.querySelectorAll('[data-bind="phone"]');
    phones.forEach(phone => {
      phone.maxLength = 24;
      phone.inputMode = 'tel';
      phone.autocomplete = 'off';
      phone.addEventListener('input', () => {
        phone.setCustomValidity('');
        state.phone = phone.value;
        numberChanged(scope, state, state.phone);
      });
    });
    scope.querySelectorAll('[data-pct-permissions]').forEach(slot => {
      const context = slot.dataset.pctPermissions;
      const subject = context === 'extension' ? 'extension and return' :
        context === 'amended' ? 'amended return review' : 'tax return';
      const note = context === 'standalone' ? '' : ' <span class="req">(needed so Shaylah can reach you)</span>';
      slot.innerHTML =
        '<label class="consent-row"><input type="checkbox" data-consent="contact" autocomplete="off"> <span>I give PCT Pro Services permission to contact me by <strong>email or phone call</strong> to prepare, ask questions about, and follow up on my '+subject+'.'+note+'</span></label>'+
        '<label class="consent-row pct-sms-consent"><input type="checkbox" data-consent="sms" autocomplete="off"> <span>'+wording+'</span></label>'+
        '<span class="pct-sms-links"><a href="'+privacy+'" target="_blank" rel="noopener noreferrer">Privacy Policy</a> · <a href="'+terms+'" target="_blank" rel="noopener noreferrer">SMS Terms of Use</a></span>';
    });
    scope.querySelectorAll('[data-consent="contact"],[data-consent="sms"]').forEach(box => {
      const key = box.dataset.consent;
      box.checked = false;
      box.addEventListener('change', () => {
        if (key === 'sms') {
          const phone = Array.from(phones).find(el => el.getClientRects().length) || phones[0];
          const number = normalizePhone(phone.value);
          if (box.checked && !number) {
            box.checked = false;
            phone.setCustomValidity(phoneError);
            phone.reportValidity();
          }
          state.consentSms = box.checked;
          state.consentSmsPhone = box.checked ? number : '';
        } else state.consentContact = box.checked;
        scope.querySelectorAll('[data-consent="'+key+'"]').forEach(other => { other.checked = box.checked; });
      });
    });
  }

  const contract = Object.freeze({version, wording, privacy, terms, phoneError, normalizePhone, payload, numberChanged, bind});
  if (typeof module === 'object' && module.exports) module.exports = contract;
  else root.PCTServiceConsent = contract;
})(globalThis);
