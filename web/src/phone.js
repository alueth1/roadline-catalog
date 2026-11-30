import { clamp, durationLabel, text } from './model.js';
import { icon } from './icons.js';

export function isIncomingCall(call) {
  return call.direction === 'incoming' && call.status === 'ringing';
}

export function isConnectedCall(call) {
  return call.status === 'active' || call.status === 'held';
}

export function trackCall(call, previous, now = Date.now()) {
  let connectedAt = previous?.connectedAt ?? null;
  if (connectedAt === null && isConnectedCall(call)) {
    const startedAt = call.startedAtUnixS * 1000;
    connectedAt = !previous && startedAt > 0 && startedAt <= now ? startedAt : now;
  }
  return { ...call, connectedAt };
}

function messageBanner(notification) {
  if (notification.app?.bundleId?.toLowerCase() !== 'com.apple.mobilesms' || notification.flags?.silent) return null;
  const title = notification.title?.trim() || 'Messages';
  const body = [notification.subtitle?.trim(), notification.message?.trim()].filter(Boolean).join(' · ');
  return { id: notification.id, title, body: body || 'New message' };
}

function callMarkup(call, waiting, canAnswerWaiting, pending) {
  const incoming = isIncomingCall(call);
  const name = call.displayName?.trim() || call.remoteId?.trim() || 'Unknown caller';
  const initials = call.displayName?.match(/\p{L}+[\p{L}\p{M}]*/gu)?.slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  const label = incoming ? (waiting ? 'Call waiting' : 'Incoming call')
    : ({ active: 'Ongoing call', held: 'On hold', disconnecting: 'Ending call' }[call.status] ?? 'Calling…');
  const button = (action, title, glyph, disabled = pending) => `<button type="button" class="call-button filled ${action}"
    data-call-action="${action}" ${disabled ? 'disabled' : ''}>${icon(glyph, 36)}<span>${title}</span></button>`;

  return `<div class="call-card">
    <div class="call-identity">
      <p class="call-label" id="call-label">${label}</p>
      <div class="call-avatar" aria-hidden="true">${initials ? text(initials) : icon('handset', 68)}</div>
      <h1 id="caller-name" title="${text(name)}">${text(name)}</h1>
    </div>
    <div class="call-controls">
      ${call.connectedAt == null ? '' : '<span class="call-duration" aria-label="Call duration"></span>'}
      <div class="call-buttons">${incoming ? button('answer', 'Accept', 'handset', pending || (waiting && !canAnswerWaiting)) +
        button('decline', 'Decline', 'hangup')
        : button('end', 'End call', 'hangup', pending || call.status === 'disconnecting')}</div>
      <p class="call-feedback" role="status"></p>
    </div>
  </div>`;
}

export function connectPhoneUI(screen, phone) {
  const dialog = screen.querySelector('.phone-call');
  const banner = screen.querySelector('.message-banner');
  const callBackground = screen.querySelectorAll('header, main');
  let call;
  let waiting = false;
  let canAnswerWaiting = false;
  let pending;
  let actionTimeout;
  let feedback = '';
  let priorFocus;
  let notice;
  let noticeTimeout;
  let lastSoundAt = 0;
  let messagesEnabled = true;

  function drawDuration() {
    const duration = dialog.querySelector('.call-duration');
    if (duration) duration.textContent = durationLabel(Date.now() - call.connectedAt);
  }

  function drawBanner() {
    banner.hidden = !notice || Boolean(call);
    if (banner.hidden) {
      banner.replaceChildren();
      return;
    }
    banner.innerHTML = `<span class="message-icon">${icon('message', 39)}</span>
      <div class="message-copy" role="status"><strong>${text(notice.title)}</strong><p>${text(notice.body)}</p></div>
      <button type="button" class="key" aria-label="Dismiss message">${icon('close', 26)}</button>`;
  }

  function clearBanner() {
    clearTimeout(noticeTimeout);
    notice = undefined;
    drawBanner();
  }

  function drawCall() {
    const wasOpen = !dialog.hidden;
    const focusedAction = document.activeElement?.dataset.callAction;
    dialog.hidden = !call;
    for (const el of callBackground) el.inert = Boolean(call);
    if (call) {
      dialog.innerHTML = callMarkup(call, waiting, canAnswerWaiting, Boolean(pending));
      dialog.querySelector('.call-feedback').textContent = feedback;
      drawDuration();
      const focusedButton = [...dialog.querySelectorAll('button:not(:disabled)')].find(button => button.dataset.callAction === focusedAction);
      if (!wasOpen || !focusedButton) dialog.focus({ preventScroll: true });
      else focusedButton.focus({ preventScroll: true });
    } else if (wasOpen) {
      dialog.replaceChildren();
      priorFocus?.focus({ preventScroll: true });
      priorFocus = undefined;
    }
  }

  function clearPending() {
    clearTimeout(actionTimeout);
    pending = undefined;
  }

  function callError() {
    if (!pending) return;
    clearPending();
    feedback = 'Couldn’t complete the action. Try again.';
    drawCall();
  }

  phone?.subscribe(({ calls, canAnswerWaiting: allowed }) => {
    const next = calls.find(isIncomingCall) || calls.find(isConnectedCall) || calls[0];
    if (!call && next) priorFocus = document.activeElement;
    if (call?.callId !== next?.callId || call?.status !== next?.status) {
      clearPending();
      feedback = '';
    }
    call = next;
    waiting = Boolean(call && calls.some(other => other.callId !== call.callId && isConnectedCall(other)));
    canAnswerWaiting = allowed;
    drawCall();
    drawBanner();
  });
  phone?.listenForError(callError);

  dialog.addEventListener('click', event => {
    const button = event.target.closest('[data-call-action]:not(:disabled)');
    if (!button || !call || pending) return;
    const request = { callId: call.callId };
    pending = request;
    feedback = 'Sending…';
    drawCall();
    actionTimeout = setTimeout(callError, 6500);
    void phone.control(button.dataset.callAction, request.callId).catch(() => {
      if (pending === request) callError();
    });
  });

  phone?.listenForNotifications((event, notification) => {
    if (event === 'clear' || (event === 'removed' && notice?.id === notification.id)) return clearBanner();
    if (!messagesEnabled || (event !== 'posted' && (event !== 'updated' || notice?.id !== notification.id))) return;
    const next = messageBanner(notification);
    if (!next) {
      if (notice?.id === notification.id) clearBanner();
      return;
    }
    const newMessage = notice?.id !== next.id && event === 'posted';
    if (newMessage) {
      clearTimeout(noticeTimeout);
      noticeTimeout = setTimeout(clearBanner, 8000);
    }
    notice = next;
    drawBanner();
    if (newMessage && !call && Date.now() - lastSoundAt >= 1500) {
      lastSoundAt = Date.now();
      void phone.playMessageSound?.().catch(() => {});
    }
  });
  banner.addEventListener('click', event => {
    if (event.target.closest('button')) clearBanner();
  });

  return {
    hasCall: () => Boolean(call),
    drawDuration,
    setMessagesEnabled(enabled) {
      messagesEnabled = enabled;
      if (!enabled) clearBanner();
    },
    handleInput(event) {
      if (!call) return false;
      const buttons = Array.from(dialog.querySelectorAll('button:not(:disabled)'));
      const index = buttons.indexOf(document.activeElement);
      if (event.type === 'rotate') {
        const next = index === -1 && event.direction < 0 ? buttons.length - 1
          : clamp(index + event.direction, 0, buttons.length - 1);
        buttons[next]?.focus({ preventScroll: true });
      } else if (event.type === 'press') {
        buttons[index]?.click();
      }
      return true;
    },
  };
}
