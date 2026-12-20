// Supabase Realtime returns the EXISTING channel when .channel(topic)
// is called with a topic that is already subscribed, and calling .on()
// on that channel then throws "cannot add postgres_changes callbacks
// ... after subscribe()". Several dashboard tiles mount useClasses()
// at once, so a fixed topic crashed the whole Overview (blank page,
// no error boundary) while Agenda (no useClasses) rendered fine.
//
// Every subscription therefore gets a unique topic per effect run:
// duplicate mounts, StrictMode remounts and async removeChannel races
// can never collide on an already-subscribed channel.
let counter = 0;

export function uniqueChannelTopic(base: string): string {
  counter += 1;
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);
  return `${base}-${counter}-${random}`;
}
