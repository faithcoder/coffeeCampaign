import { useEffect, useRef, useState } from 'react';
import { QrCode, Keyboard, LocateFixed, MapPin } from 'lucide-react';
export type Branch = {
  legacy_code?: string;
  numeric_code?: string;
  id: string;
  code: string;
  name: string;
  address: string;
  partner_name: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
};
export function distanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const rad = (n: number) => (n * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude),
    dLon = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
export function branchCode(value: string, origin: string) {
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.search || url.hash) return null;
    const match = url.pathname.match(/^\/r\/([A-Za-z0-9_-]{3,64})$/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}
export function BranchPicker({
  branches,
  value,
  onChange,
}: {
  branches: Branch[];
  value: string;
  onChange: (id: string) => void;
}) {
  const [search, setSearch] = useState(''),
    [manual, setManual] = useState(''),
    [position, setPosition] = useState<{ latitude: number; longitude: number } | null>(null),
    [status, setStatus] = useState(''),
    [running, setRunning] = useState(false),
    [locating, setLocating] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const video = useRef<HTMLVideoElement>(null),
    stream = useRef<MediaStream | null>(null),
    generation = useRef(0),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    mounted = useRef(true);
  function stop() {
    generation.current++;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    if (timer.current) clearTimeout(timer.current);
    if (video.current) video.current.srcObject = null;
    setRunning(false);
  }
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      stream.current?.getTracks().forEach((t) => t.stop());
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  function choose(code: string) {
    const branch = branches.find((b) =>
      [b.code, b.legacy_code, b.numeric_code].some(
        (c) => c?.toUpperCase() === (branchCode(code, location.origin) ?? code).toUpperCase(),
      ),
    );
    if (!branch) {
      setStatus('This branch is not eligible for this voucher. Choose an eligible branch below.');
      return false;
    }
    stop();
    setBrowsing(false);
    setSearch('');
    onChange(branch.id);
    setStatus(`Selected ${branch.partner_name} · ${branch.name}. Confirm the address before continuing.`);
    return true;
  }
  async function scan() {
    const Detector = (
      window as Window & {
        BarcodeDetector?: new (options: { formats: string[] }) => {
          detect(video: HTMLVideoElement): Promise<{ rawValue: string }[]>;
        };
      }
    ).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) {
      setShowCode(true);
      setStatus(
        'Camera scanning is unavailable here. Use your phone camera to open the QR link, or enter the branch code below.',
      );
      return;
    }
    stop();
    const current = ++generation.current;
    setRunning(true);
    setStatus('Point the camera at the branch QR code.');
    try {
      const detector = new Detector({ formats: ['qr_code'] });
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      if (current !== generation.current || !mounted.current) {
        media.getTracks().forEach((t) => t.stop());
        return;
      }
      stream.current = media;
      if (!video.current) {
        stop();
        return;
      }
      video.current.srcObject = media;
      await video.current.play();
      const read = async () => {
        if (current !== generation.current || !video.current) return;
        try {
          const codes = await detector.detect(video.current);
          if (current !== generation.current) return;
          for (const code of codes) {
            const parsed = branchCode(code.rawValue, location.origin);
            if (parsed && choose(parsed)) return;
            if (!parsed)
              setStatus('Scan a branch QR from this application. You can also enter its branch code.');
          }
        } catch {
          if (current === generation.current) {
            setStatus('Camera scan failed. Enter the branch code or search below.');
            stop();
            return;
          }
        }
        if (current === generation.current)
          timer.current = setTimeout(() => {
            void read();
          }, 250);
      };
      void read();
    } catch {
      if (current === generation.current) {
        setStatus(
          'Camera permission was denied or no camera is available. Search or enter the branch code instead.',
        );
        stop();
      }
    }
  }
  function nearby() {
    if (!navigator.geolocation) {
      setStatus('Location is unavailable. Search by café, area or branch instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (!mounted.current) return;
        setBrowsing(true);
        setPosition({ latitude: p.coords.latitude, longitude: p.coords.longitude });
        setStatus('Eligible branches sorted by distance. Your selected branch is unchanged.');
        setLocating(false);
      },
      () => {
        if (!mounted.current) return;
        setStatus('Location was not available. Search by café, area or branch instead.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  }
  const selected = branches.find((b) => b.id === value);
  const terms = search.trim().toLowerCase().split(/\s+/);
  const filtered = branches.filter((branch) => {
    const text = [
      branch.partner_name,
      branch.name,
      branch.address,
      branch.code,
      branch.legacy_code,
      branch.numeric_code,
    ]
      .join(' ')
      .toLowerCase();
    return terms.every((term) => text.includes(term));
  });
  const distance = (b: Branch) =>
    position &&
    b.latitude !== null &&
    b.latitude !== undefined &&
    b.longitude !== null &&
    b.longitude !== undefined
      ? distanceKm(position, { latitude: Number(b.latitude), longitude: Number(b.longitude) })
      : Infinity;
  const sorted = [...filtered].sort((a, b) => (position ? distance(a) - distance(b) : 0));
  return (
    <div className="branchPicker">
      <h3>Choose an outlet</h3>
      <div className="branchMethods">
        <button type="button" onClick={scan} disabled={running}>
          <QrCode />
          Scan branch QR
        </button>
        <button
          type="button"
          aria-expanded={showCode}
          onClick={() => {
            stop();
            setShowCode(!showCode);
          }}
        >
          <Keyboard />
          Enter branch code
        </button>
        <button
          type="button"
          disabled={locating}
          onClick={() => {
            stop();
            nearby();
          }}
        >
          <LocateFixed />
          {locating ? 'Finding nearby branches…' : 'Find nearby branches'}
        </button>
      </div>
      {running && (
        <button type="button" className="quiet" onClick={stop}>
          Stop camera
        </button>
      )}
      <video ref={video} hidden={!running} muted playsInline aria-label="Branch QR camera" />
      {showCode && (
        <div className="codeEntry">
          <label>
            Branch code
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Code on the counter sign"
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  choose(manual.trim());
                }
              }}
            />
          </label>
          <button type="button" disabled={!manual.trim()} onClick={() => choose(manual.trim())}>
            Use branch code
          </button>
        </div>
      )}
      {status && (
        <p role="status" className="branchFeedback">
          {status}
        </p>
      )}
      {position && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setPosition(null);
            setStatus('Location cleared.');
          }}
        >
          Clear location
        </button>
      )}
      <div className="branchSearch">
        <label>
          Search café, area or branch
          <input
            type="search"
            placeholder="Name, area or branch code"
            value={search}
            onFocus={() => setBrowsing(true)}
            onChange={(e) => {
              setSearch(e.target.value);
              setBrowsing(true);
              setStatus('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (sorted.length === 1) choose(sorted[0].code);
              }
              if (e.key === 'Escape') {
                setBrowsing(false);
                setSearch('');
              }
            }}
          />
        </label>
        {(browsing || !selected) && (
          <>
            <p role="status">
              {sorted.length
                ? `${sorted.length} eligible ${sorted.length === 1 ? 'branch' : 'branches'}`
                : 'No branches match your search. Clear or change the search.'}
            </p>
            <div className="branchMatches" role="group" aria-label="Matching branches">
              {sorted.map((branch) => (
                <button
                  type="button"
                  key={branch.id}
                  data-branch={branch.id}
                  aria-pressed={branch.id === value}
                  onClick={() => choose(branch.code)}
                >
                  <MapPin size={18} />
                  <span>
                    <strong>
                      {branch.partner_name} · {branch.name}
                    </strong>
                    <small>
                      {branch.code} · {branch.address}
                    </small>
                  </span>
                  {Number.isFinite(distance(branch)) && <small>{distance(branch).toFixed(1)} km</small>}
                </button>
              ))}
            </div>
          </>
        )}
        {selected && (
          <p className="chosenOutlet" data-branch={selected.id}>
            <strong>
              Selected branch · {selected.partner_name} · {selected.name}
            </strong>
            <br />
            {selected.code} · {selected.address}
          </p>
        )}
      </div>
    </div>
  );
}
