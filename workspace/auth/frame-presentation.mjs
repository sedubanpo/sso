// Keep the selected app frame laid out while authentication starts. A display:none
// frame can defer browser work required by its login bootstrap. The opaque gate
// covers it; inert and aria-hidden prevent interaction until authenticated.
export function presentFrames(frames, selected, state, host) {
  const preparing = frames.has(selected) && state === 'pending';
  host.classList.toggle('is-preparing', preparing);
  for (const [id, frame] of frames) {
    const ready = id === selected && state === 'ready';
    const hidden = !(ready || (id === selected && preparing));
    const inert = !ready;
    if (frame.hidden !== hidden) frame.hidden = hidden;
    if (frame.inert !== inert) frame.inert = inert;
    const ariaHidden = frame.getAttribute('aria-hidden');
    if (ready && ariaHidden !== null) frame.removeAttribute('aria-hidden');
    if (!ready && ariaHidden !== 'true') frame.setAttribute('aria-hidden', 'true');
  }
}
