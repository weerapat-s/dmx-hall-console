import { useEffect, useRef, useState } from 'react';
import { toHex } from '../../core/color';
import { cueTiming } from '../../core/show';
import { PAGE_SIZE, SCENE_SLOTS, type RGB, type Scene } from '../../core/types';
import { ask, canRecord, cmd, confirmBox, sameArr, saveScene, sceneColor, set, toast, useApp } from '../store';
import { Icon, Panel } from '../ui';

const PAGES = SCENE_SLOTS / PAGE_SIZE;
const MOVE_NAME: Record<string, string> = { circle: 'วงกลม', pan: 'ส่าย', tilt: 'ก้มเงย', eight: 'เลขแปด' };
const FX_NAME: Record<string, string> = { chase: 'วิ่งไล่', wave: 'คลื่น', pulse: 'หายใจ', rainbow: 'สายรุ้ง', strobe: 'กระพริบ' };

/** ภาพย่อของซีน: ไล่สีตามสีของไฟในซีน */
export function sceneThumb(s: Scene): string {
  const cols: RGB[] = [];
  for (const l of Object.values(s.looks)) if (l.c && (l.i ?? 1) > 0.05) cols.push(l.c);
  if (!cols.length) return '#2b2b2b';
  const uniq: string[] = [];
  for (const c of cols) { const h = toHex(c.map(v => Math.round(v / 32) * 32 - 1).map(v => Math.max(0, v)) as RGB); if (!uniq.includes(h)) uniq.push(h); }
  const pick = uniq.slice(0, 4).map(h => mute(h));
  if (pick.length === 1) return `radial-gradient(120% 140% at 50% 0%, ${pick[0]} 0%, ${dark(pick[0])} 100%)`;
  return `linear-gradient(120deg, ${pick.map((c, i) => `${c} ${(i / (pick.length - 1)) * 100}%`).join(', ')})`;
}
const mute = (h: string) => { const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)); return toHex(c.map(v => v * 0.78 + 20) as RGB); };
const dark = (h: string) => { const c = [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)); return toHex(c.map(v => v * 0.25) as RGB); };

export function Bottom() {
  const tab = useApp(s => s.bottom);
  const cues = useApp(s => s.show?.cues.length ?? 0);
  const tabs = [{ id: 'scenes', label: 'ซีน' }, { id: 'cues', label: `ไทม์ไลน์คิว${cues ? ` (${cues})` : ''}` }];
  return (
    <Panel className="p-bottom" tabs={tabs} active={tab} onTab={id => set({ bottom: id as 'scenes' | 'cues', record: false })}
      tools={tab === 'scenes' ? <SceneTools /> : <span className="dim">P = เล่น/หยุด · Space = ข้ามไปคิวถัดไป</span>}>
      {tab === 'scenes' ? <ScenePads /> : <Timeline />}
    </Panel>
  );
}

function SceneTools() {
  const page = useApp(s => s.page);
  const solo = useApp(s => s.show?.settings.solo ?? false);
  const anyOn = useApp(s => (s.frame?.levels ?? []).some(v => v > 0));
  const pageHas = useApp(s => Array.from({ length: PAGES }, (_, p) => (s.frame?.levels ?? []).slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE).some(v => v > 0)), sameArr);
  return (
    <>
      <div className="seg">
        {Array.from({ length: PAGES }, (_, p) => (
          <button key={p} className={page === p ? 'on' : ''} onClick={() => set({ page: p })} title={`ซีน ${p * PAGE_SIZE + 1}–${p * PAGE_SIZE + PAGE_SIZE}`}>
            {String.fromCharCode(65 + p)}{pageHas[p] && page !== p ? ' •' : ''}
          </button>
        ))}
      </div>
      <div className="sep" />
      <label className="check dim" title="เปิดซีนใหม่แล้วซีนอื่นค่อย ๆ ดับ">
        <input type="checkbox" checked={solo} onChange={e => cmd({ t: 'settings', patch: { solo: e.target.checked } })} />ทีละซีน
      </label>
      <button className="btn sm" disabled={!anyOn} onClick={() => cmd({ t: 'sceneReleaseAll' })}><Icon n="release" size={12} />ปล่อยทั้งหมด</button>
    </>
  );
}

// ---------------- ซีน (แบบ Project panel) ----------------
function ScenePads() {
  const page = useApp(s => s.page);
  const record = useApp(s => s.record);
  const scenes = useApp(s => s.show?.scenes.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE) ?? [], sameArr);
  const levels = useApp(s => (s.frame?.levels ?? []).slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE), sameArr);
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const can = useApp(canRecord);
  const press = (slot: number, s: Scene | null) => {
    if (record || !s) {
      if (!s && !record && !can) { toast('ช่องว่าง — ปรับไฟใน Programmer หรือเปิดซีนก่อน แล้วคลิกช่องนี้เพื่อบันทึก', 'warn'); return; }
      void saveScene(slot);
      return;
    }
    cmd({ t: 'sceneToggle', slot });
  };

  const menu = (e: React.MouseEvent, slot: number, s: Scene | null) => {
    e.preventDefault();
    if (!s) return;
    set({
      menu: {
        x: e.clientX, y: e.clientY, items: [
          { label: 'เปลี่ยนชื่อ…', run: async () => { const v = await ask({ title: 'ชื่อซีน', value: s.name, ok: 'บันทึก' }); if (v !== null) cmd({ t: 'sceneEdit', slot, name: v }); } },
          { label: `เวลาเฟด… (${s.fade} วิ)`, run: async () => { const v = await ask({ title: 'เวลาเฟดเข้า/ออก (วินาที)', value: String(s.fade), input: 'number', ok: 'บันทึก' }); if (v !== null && v.trim() !== '') cmd({ t: 'sceneEdit', slot, fade: +v }); } },
          { label: 'เพิ่มเข้าไทม์ไลน์คิว', run: () => { cmd({ t: 'cueAdd', slot }); toast(`เพิ่ม “${s.name}” เข้าไทม์ไลน์คิวแล้ว`); } },
          { label: 'บันทึกทับด้วยภาพบนเวทีตอนนี้…', run: () => void saveScene(slot) },
          { label: 'ลบซีน', danger: true, run: async () => { if (await confirmBox(`ลบซีน “${s.name}”?`, 'ลบแล้วกู้คืนไม่ได้ และจะถูกเอาออกจากไทม์ไลน์คิวด้วย', 'ลบ', true)) cmd({ t: 'sceneDelete', slot }); } },
        ],
      },
    });
  };

  return (
    <div className={'pads' + (record ? ' recording' : '') + (can ? ' can-save' : '')}>
      {scenes.map((s, i) => {
        const slot = page * PAGE_SIZE + i, l = levels[i] ?? 0;
        const n = Object.keys(s?.looks ?? {}).length;
        const key = i < 10 ? (i === 9 ? '0' : String(i + 1)) : '';
        return (
          <button key={slot}
            className={'pad' + (!s ? ' empty' : '') + (l > 0 ? ' active' : '') + (over === slot ? ' drop' : '')}
            style={{ ['--th' as string]: s ? sceneThumb(s) : undefined, ['--l' as string]: l }}
            onClick={() => press(slot, s)} onContextMenu={e => menu(e, slot, s)}
            title={s ? `${s.name} · ${n} ชุด · เฟด ${s.fade} วิ${s.move ? ` · หมุน${MOVE_NAME[s.move.type]} ${s.move.speed} รอบ/นาที` : ''}${key ? ` · คีย์ ${key}` : ''}${record ? ' — คลิกเพื่อบันทึกทับ' : ''}` : can ? 'คลิกเพื่อบันทึกภาพบนเวทีตอนนี้ลงช่องนี้' : 'ช่องว่าง'}
            draggable={!!s && !record}
            onDragStart={e => { setDrag(slot); e.dataTransfer.effectAllowed = 'move'; }}
            onDragEnd={() => { setDrag(null); setOver(null); }}
            onDragOver={e => { if (drag !== null) { e.preventDefault(); setOver(slot); } }}
            onDragLeave={() => setOver(o => (o === slot ? null : o))}
            onDrop={e => { e.preventDefault(); if (drag !== null && drag !== slot) cmd({ t: 'sceneMove', from: drag, to: slot }); setDrag(null); setOver(null); }}
          >
            <div className="thumb">
              <span className="n">{String(slot + 1).padStart(2, '0')}</span>
              {(s?.fx || s?.move) && <span className="fxb">
                {s.fx && <><Icon n="bolt" size={9} />{FX_NAME[s.fx.type]}</>}
                {s.move && <><Icon n="refresh" size={9} />{MOVE_NAME[s.move.type]}</>}
              </span>}
              {l > 0 && <span className="pct">{Math.round(l * 100)}%</span>}
              {s && l > 0 && <i className="lvl" />}
            </div>
            <div className="cap">
              <span className="name">{s ? s.name : record || can ? '＋ บันทึกที่นี่' : 'ว่าง'}</span>
              {s && <span className="dur">{n}·{s.fade}s</span>}
            </div>
          </button>
        );
      })}
    </div>
  );
}

// ---------------- ไทม์ไลน์คิว (ลากวางได้) ----------------
const X0 = 10;                         // ระยะเว้นซ้ายของแทร็ก
const SCENE_MIME = 'application/x-dmx-scene';
const snap = (v: number, fine: boolean) => (fine ? Math.round(v * 10) / 10 : Math.round(v * 2) / 2);
const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

type Edit = { i: number; kind: 'move' | 'len' | 'fade'; x0: number; dx: number; fade: number; dur: number; moved: boolean };

function Timeline() {
  const show = useApp(s => s.show);
  const cur = useApp(s => s.frame?.cue ?? -1);
  const cueT = useApp(s => s.frame?.cueT ?? 0);
  const playing = useApp(s => s.frame?.playing ?? false);
  const [scale, setScale] = useState(28);           // พิกเซลต่อวินาที
  const [edit, setEdit] = useState<Edit | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const pan = useRef<{ x: number; left: number } | null>(null);
  const [scrub, setScrub] = useState(false);
  const zoomAt = useRef<{ t: number; px: number } | null>(null);

  // Ctrl/⌘ + ล้อ ต้องกันไม่ให้ทั้งหน้าต่างซูม (React onWheel เป็น passive)
  const hasShow = !!show;
  useEffect(() => {
    const el = lane.current; if (!el) return;
    const stop = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); };
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, [hasShow]);

  // ซูมแล้วให้จุดใต้เมาส์อยู่ที่เดิม
  useEffect(() => {
    const z = zoomAt.current, el = lane.current; if (!z || !el) return;
    el.scrollLeft = Math.max(0, X0 + z.t * scale - z.px); zoomAt.current = null;
  }, [scale]);

  const timing = show ? show.cues.map(q => cueTiming(show, q)) : [];
  const starts: number[] = [];
  timing.reduce((t, x, i) => { starts[i] = t; return t + x.dur; }, 0);
  const total = timing.reduce((t, x) => t + x.dur, 0);
  const headT = cur >= 0 && cur < timing.length ? starts[cur] + Math.min(cueT, timing[cur].dur) : 0;

  // เล่นอยู่: เลื่อนให้เห็นหัวเล่นเสมอ
  useEffect(() => {
    const el = lane.current; if (!el || !playing) return;
    const x = X0 + headT * scale;
    if (pan.current || scrub) return;          // ผู้ใช้กำลังเลื่อนเอง ไม่แย่ง
    if (x < el.scrollLeft + 40 || x > el.scrollLeft + el.clientWidth - 80) el.scrollLeft = Math.max(0, x - el.clientWidth / 3);
  }, [headT, playing, scale, scrub]);

  if (!show) return null;
  const scenes = show.scenes.map((s, i) => (s ? { i, s } : null)).filter(Boolean) as { i: number; s: Scene }[];

  /** เวลา (วินาที) ใต้เมาส์ */
  const timeAt = (clientX: number) => {
    const el = lane.current!; const r = el.getBoundingClientRect();
    return (clientX - r.left + el.scrollLeft - X0) / scale;
  };
  /** ตำแหน่งแทรกจากเวลา: ก่อนคลิปที่จุดกึ่งกลางอยู่ทางขวา */
  const slotAt = (t: number, skip = -1) => {
    let k = 0;
    for (let i = 0; i < timing.length; i++) { if (i === skip) continue; if (t > starts[i] + timing[i].dur / 2) k++; }
    return k;
  };

  // ----- ลากคลิป: ย้าย / ยืดความยาว / ปรับเฟด -----
  const down = (e: React.PointerEvent, i: number, kind: Edit['kind']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setEdit({ i, kind, x0: e.clientX, dx: 0, fade: timing[i].fade, dur: timing[i].dur, moved: false });
  };
  const move = (e: React.PointerEvent) => {
    if (!edit) return;
    const dx = e.clientX - edit.x0, moved = edit.moved || Math.abs(dx) > 3;
    const fine = e.shiftKey, base = timing[edit.i];
    if (edit.kind === 'move') setEdit({ ...edit, dx, moved });
    else if (edit.kind === 'len') setEdit({ ...edit, dx, moved, dur: Math.max(Math.max(0.5, base.fade), snap(base.dur + dx / scale, fine)) });
    else {
      const fade = Math.max(0, Math.min(60, snap(base.fade + dx / scale, fine)));
      setEdit({ ...edit, dx, moved, fade, dur: Math.max(fade + base.hold, 0.5) });
    }
  };
  const up = (e: React.PointerEvent) => {
    const ed = edit; setEdit(null);
    if (!ed) return;
    if (!ed.moved) { if (ed.kind === 'move') cmd({ t: 'cueJump', index: ed.i }); return; }
    if (ed.kind === 'move') {
      const to = slotAt(timeAt(e.clientX), ed.i);
      if (to !== ed.i) cmd({ t: 'cueMove', from: ed.i, to });
    } else if (ed.kind === 'len') cmd({ t: 'cueEdit', index: ed.i, hold: Math.max(0, ed.dur - timing[ed.i].fade) });
    else cmd({ t: 'cueEdit', index: ed.i, fade: ed.fade });
  };

  // ----- เลื่อนไทม์ไลน์: ล้อเมาส์ / ทัชแพด / ลากพื้นที่ว่าง · Ctrl/⌘ + ล้อ = ซูม -----
  const wheel = (e: React.WheelEvent) => {
    const el = lane.current!;
    if (e.ctrlKey || e.metaKey) {
      const r = el.getBoundingClientRect(), px = e.clientX - r.left;
      zoomAt.current = { t: (px + el.scrollLeft - X0) / scale, px };
      setScale(v => Math.max(4, Math.min(120, Math.round(v * (e.deltaY < 0 ? 1.2 : 1 / 1.2)))));
      return;
    }
    el.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  };
  const panDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pan.current = { x: e.clientX, left: lane.current!.scrollLeft };
  };
  const panMove = (e: React.PointerEvent) => { const p = pan.current; if (p) lane.current!.scrollLeft = p.left - (e.clientX - p.x); };
  const panUp = () => { pan.current = null; };

  // ----- ลากหัวเล่นบนไม้บรรทัด -----
  const seek = (e: React.PointerEvent) => cmd({ t: 'cueSeek', time: Math.max(0, Math.min(total - 0.01, timeAt(e.clientX))) });

  // ----- วางซีนจากแถบด้านบน -----
  const over = (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(SCENE_MIME)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
    setDropAt(slotAt(timeAt(e.clientX)));
  };
  const drop = (e: React.DragEvent) => {
    const v = e.dataTransfer.getData(SCENE_MIME); setDropAt(null);
    if (v === '') return;
    e.preventDefault();
    cmd({ t: 'cueAdd', slot: +v, index: slotAt(timeAt(e.clientX)) });
  };

  const clipMenu = (e: React.MouseEvent, i: number) => {
    e.preventDefault();
    const q = show.cues[i], tm = timing[i];
    set({
      menu: {
        x: e.clientX, y: e.clientY, items: [
          { label: 'เล่นจากคิวนี้', run: () => { cmd({ t: 'cueJump', index: i }); cmd({ t: 'cuePlay' }); } },
          { label: `เวลาเฟด… (${tm.fade} วิ${q.fade === undefined ? ' ตามซีน' : ''})`, run: async () => { const v = await ask({ title: 'เวลาเฟดเข้า (วินาที) — เว้นว่าง = ใช้ของซีน', value: q.fade === undefined ? '' : String(q.fade), input: 'number', ok: 'บันทึก' }); if (v !== null) cmd({ t: 'cueEdit', index: i, fade: v.trim() === '' ? null : +v }); } },
          { label: `เวลาค้าง… (${tm.hold} วิ)`, run: async () => { const v = await ask({ title: 'ค้างไว้กี่วินาทีหลังเฟดเสร็จ ก่อนไปคิวถัดไป', value: String(tm.hold), input: 'number', ok: 'บันทึก' }); if (v !== null && v.trim() !== '') cmd({ t: 'cueEdit', index: i, hold: +v }); } },
          { label: 'ทำซ้ำคิวนี้', run: () => { const slot = show.scenes.findIndex(x => x?.id === q.scene); if (slot >= 0) cmd({ t: 'cueAdd', slot, index: i + 1 }); } },
          { label: 'ลบออกจากไทม์ไลน์', danger: true, run: () => cmd({ t: 'cueRemove', index: i }) },
        ],
      },
    });
  };

  // เส้นบอกเวลา: ห่างพอดีกับการซูม
  const stepT = scale >= 40 ? 1 : scale >= 16 ? 5 : scale >= 6 ? 10 : 30;
  const width = X0 + (total + 30) * scale;
  const ticks = Array.from({ length: Math.ceil((width / scale) / stepT) + 1 }, (_, k) => k * stepT);
  const movingTo = edit?.kind === 'move' && edit.moved ? slotAt(timeAt(edit.x0 + edit.dx), edit.i) : null;
  const markAt = (k: number) => X0 + (k < starts.length ? starts[k] : total) * scale - 2;

  return (
    <div className="tl">
      <div className="tl-tools">
        <button className={'btn sm' + (playing ? ' on' : '')} disabled={!show.cues.length} onClick={() => cmd({ t: playing ? 'cuePause' : 'cuePlay' })} title="คีย์ P">
          <Icon n={playing ? 'pause' : 'play'} size={12} />{playing ? 'หยุดชั่วคราว' : 'เล่นจนจบ'}
        </button>
        <button className="btn sm" disabled={cur < 0} onClick={() => cmd({ t: 'cueStop' })}><Icon n="stop" size={12} />หยุด</button>
        <span className="tc mono">{mmss(headT)} / {mmss(total)}</span>
        <div className="sep" />
        <div className="bin" title="ลากซีนลงไทม์ไลน์ · คลิก = ต่อท้าย">
          {scenes.length === 0 && <span className="dim">ยังไม่มีซีน — บันทึกซีนก่อน</span>}
          {scenes.map(({ i, s }) => {
            const c = sceneColor(s);
            return (
              <button key={i} className="chip" draggable style={{ ['--cc' as string]: c ? toHex(c.map(v => v * 0.55) as RGB) : '#3d5f8a' }}
                onDragStart={e => { e.dataTransfer.setData(SCENE_MIME, String(i)); e.dataTransfer.effectAllowed = 'copy'; }}
                onDragEnd={() => setDropAt(null)}
                onClick={() => cmd({ t: 'cueAdd', slot: i })} title={`${s.name} — ลากไปวาง หรือคลิกเพื่อต่อท้าย`}>
                <i>{String(i + 1).padStart(2, '0')}</i>{s.name}
              </button>
            );
          })}
        </div>
        <div className="zoom">
          <button className="btn sm icon" onClick={() => setScale(v => Math.max(4, Math.round(v / 1.4)))} title="ย่อ">−</button>
          <button className="btn sm icon" onClick={() => setScale(v => Math.min(120, Math.round(v * 1.4)))} title="ขยาย">+</button>
        </div>
      </div>
      <div className="tl-body">
        <div className="tl-heads"><div>เวลา</div><div className="trk">คิว · ไฟ</div><div className="hint">ลากคลิป = ย้าย<br />ลากขอบขวา = ยาว/สั้น<br />ลากจุดบน = เฟด<br />ลากที่ว่าง/ล้อเมาส์ = เลื่อน<br />ลากเวลาด้านบน = หัวเล่น<br />Ctrl/⌘+ล้อ = ซูม</div></div>
        <div className="tl-lane" ref={lane} onWheel={wheel} onDragOver={over} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt(null); }} onDrop={drop}>
          <div style={{ width, position: 'relative', minHeight: '100%' }}>
            <div className={'tl-ruler' + (scrub ? ' scrubbing' : '')} title="คลิกหรือลากเพื่อเลื่อนหัวเล่น"
              onPointerDown={e => { if (e.button !== 0 || !total) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setScrub(true); seek(e); }}
              onPointerMove={e => { if (scrub) seek(e); }} onPointerUp={() => setScrub(false)} onPointerCancel={() => setScrub(false)}>
              {ticks.map(t => <span key={t} style={{ left: X0 + t * scale }}>{mmss(t)}</span>)}
            </div>
            <div className={'tl-track' + (dropAt !== null ? ' dropping' : '')} onPointerDown={panDown} onPointerMove={panMove} onPointerUp={panUp} onPointerCancel={panUp}>
              {show.cues.length === 0 && <div className="tl-empty">ลากซีนจากแถบด้านบนมาวางตรงนี้ (หรือคลิกที่ซีนเพื่อต่อท้าย)</div>}
              {show.cues.map((q, i) => {
                const slot = show.scenes.findIndex(x => x?.id === q.scene), s = show.scenes[slot];
                const live = edit && edit.i === i ? edit : null;
                const fade = live ? live.fade : timing[i].fade, dur = live ? live.dur : timing[i].dur;
                const c = s ? sceneColor(s) : null;
                const dx = live?.kind === 'move' && live.moved ? live.dx : 0;
                return (
                  <div key={i} className={'clip' + (i === cur ? ' cur' : '') + (dx ? ' dragging' : '')}
                    style={{ left: X0 + starts[i] * scale + dx, width: Math.max(18, dur * scale - 3), ['--cc' as string]: c ? toHex(c.map(v => v * 0.55) as RGB) : '#3d5f8a' }}
                    onPointerDown={e => down(e, i, 'move')} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setEdit(null)}
                    onContextMenu={e => clipMenu(e, i)} title={`${s?.name ?? 'ซีนหาย'} · เฟด ${fade} วิ · ยาว ${dur} วิ — ลากเพื่อย้าย · คลิก = ไปคิวนี้ · คลิกขวา = เมนู`}>
                    <div className="ramp" style={{ width: Math.min(fade, dur) * scale }} />
                    <div className="fh" style={{ left: Math.min(fade, dur) * scale - 5 }} onPointerDown={e => down(e, i, 'fade')} title="ลากซ้าย-ขวา = เวลาเฟด (Shift = ละเอียด)" />
                    <div className="ct">{String(i + 1).padStart(2, '0')} · {s?.name ?? '—'}{s?.move && <span className="mvb" title={`หมุน: ${MOVE_NAME[s.move.type]}`}> ↻ {MOVE_NAME[s.move.type]}</span>}</div>
                    <div className="cm">{live && live.kind !== 'move' ? `เฟด ${fade}s · ยาว ${dur}s` : `เฟด ${fade}s · ค้าง ${+(dur - fade).toFixed(2)}s`}</div>
                    <button className="del" title="ลบออกจากไทม์ไลน์" onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); cmd({ t: 'cueRemove', index: i }); }}><Icon n="x" size={10} /></button>
                    <div className="rh" onPointerDown={e => down(e, i, 'len')} title="ลากขอบ = ความยาวคิว (Shift = ละเอียด)" />
                  </div>
                );
              })}
              {movingTo !== null && <div className="ins" style={{ left: markAt(movingTo >= (edit?.i ?? 0) ? movingTo + 1 : movingTo) }} />}
              {dropAt !== null && <div className="ins" style={{ left: markAt(dropAt) }} />}
            </div>
            <div className="tl-pan" onPointerDown={panDown} onPointerMove={panMove} onPointerUp={panUp} onPointerCancel={panUp} title="ลากเพื่อเลื่อนไทม์ไลน์" />
            {cur >= 0 && <div className="playhead" style={{ left: X0 + headT * scale }} />}
          </div>
        </div>
      </div>
    </div>
  );
}
