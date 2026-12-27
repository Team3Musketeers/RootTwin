// Page "?ops=live": the same desks as in the game, on a plant that really talks. With the server of the project behind it that is
// a controller over OPC UA, simulated or real; without one the night watch runs in this page on a plant that only sends messages.
import { useCallback, useEffect, useMemo, useState } from "react";
import { LivePlay } from "./live/play";
import { about, PageSource, ServerSource, type Source } from "./live/source";
import { Room, type Desk } from "./Room";
import { LiveGate } from "./ui/Live";

export function LivePlant({ onDesk }: { onDesk: (d: Desk | null) => void }) {
  const [source, setSource] = useState<Source | null>(null), [needs, setNeeds] = useState<"wait" | "login" | "nothing">("wait"), away = useCallback(() => setSource(null), []);
  const look = useCallback(() => void about().then((a) => { if (a?.on && a.pack) { const s = new ServerSource(a); s.onOut = () => { setSource(null); setNeeds("login"); }; setSource(s); } else setNeeds(a?.on && a.login ? "login" : "nothing"); }), []);
  useEffect(look, [look]);
  useEffect(() => { source?.open(); return () => source?.close(); }, [source]);
  const play = useMemo(() => source && new LivePlay(source), [source]);
  if (!play) return <LiveGate needs={needs} onLogin={look} onPage={() => setSource(new PageSource())} />;
  return <Room g={play} demo={false} shared={null} onDesk={onDesk} onAgain={away} onLeave={away} />;
}
