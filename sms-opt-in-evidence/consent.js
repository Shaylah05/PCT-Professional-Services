'use strict';

(() => {
  const endpoint = 'https://us-central1-pct-tax-return-review.cloudfunctions.net/recordServiceSmsConsent';
  const form = document.querySelector('#permissions');
  const {mobile} = form.elements;
  const state = {};
  const consent = window.PCTServiceConsent;
  consent.bind(form, state);
  const controls = form.querySelector('fieldset');
  const result = document.querySelector('#result');
  const version = consent.version;
  let requestId, saving = false;

  function resetChoices() {
    form.reset();
    state.phone = state.consentSmsPhone = '';
    state.consentContact = state.consentSms = false;
    requestId = null;
  }

  function announce(text, error = false) {
    result.classList.toggle('error', error);
    result.textContent = text;
  }

  function edited() {
    requestId = null;
    mobile.setCustomValidity('');
    announce('');
  }

  form.addEventListener('input', edited);
  form.addEventListener('change', edited);

  async function call(options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(endpoint, {
        ...options, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (data.version !== version) throw new Error();
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (saving || controls.disabled) return;
    const phone = consent.normalizePhone(mobile.value);
    if (!phone) {
      mobile.setCustomValidity(consent.phoneError);
      mobile.reportValidity();
      return;
    }
    if (state.consentSms && state.consentSmsPhone !== phone) {
      resetChoices();
      announce('Please review your choices for the new number.', true);
      return;
    }
    saving = true;
    controls.disabled = true;
    announce('Saving your choices…');
    try {
      requestId ||= crypto.randomUUID();
      const input = {requestId, phone, ...consent.payload(state)};
      const saved = await call({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input)});
      if (saved.recorded !== true || saved.smsServiceOptIn !== input.smsServiceOptIn ||
          saved.consentContact !== input.consentContact || saved.requestId !== input.requestId) throw new Error();
      resetChoices();
      announce(input.smsServiceOptIn
        ? 'Saved. You chose optional service texts. Text delivery is paused. No text was sent.'
        : 'Saved. You did not sign up for service texts. No text was sent.');
    } catch {
      announce('We couldn’t confirm your choices. Please try again or contact PCT support.', true);
    } finally {
      saving = false;
      controls.disabled = false;
    }
  });

  // Keep the phone field closed while this separate service is on hold.
  resetChoices();
  call().then(data => {
    if (data.available !== true) throw new Error();
    controls.disabled = false;
    announce('');
  }).catch(() => announce('This form is temporarily unavailable. No information was submitted. Please try again later.', true));
  window.addEventListener('pageshow', event => {
    if (event.persisted) { resetChoices(); announce(''); }
  });
})();
