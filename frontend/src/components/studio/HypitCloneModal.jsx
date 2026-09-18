import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Code2,
  Play,
  Copy,
  Check,
  RotateCcw,
  X,
  Layers,
  FileVideo,
  Type,
  Sliders,
  ChevronRight,
  AlertCircle
} from 'lucide-react';
import { getApiUrl } from '../../config';

export const DEFAULT_TEMPLATES = [
  {
    id: 'viral-ranking',
    title: 'Top 3 Ranked Countdown',
    description: 'High retention countdown template with instant hook and kinetic pacing.',
    svml: `<svml>
  <Meta title="Top 3 Ranked" aspectRatio="9:16" duration="30" />
  <Script>
    <Line id="1" character="Host" voice="adam">Stop scrolling! Here are 3 things you must know today.</Line>
    <Line id="2" character="Host" voice="adam">Number 3 will completely blow your mind.</Line>
    <Line id="3" character="Host" voice="adam">Number 2 is the secret top creators never tell you.</Line>
    <Line id="4" character="Host" voice="adam">And Number 1 is changing the whole game right now.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="b-roll" src="hook_visual.mp4" anchor="Stop scrolling" />
    <Media id="m2" type="motion_graphic" graphic="sparkles" anchor="blow your mind" />
    <Media id="m3" type="b-roll" src="reveal.mp4" anchor="changing the whole game" />
  </MediaTrack>
  <CaptionTrack preset="hormozi" highlightColor="#FFE600" fontSize="38" />
</svml>`
  },
  {
    id: 'problem-solution',
    title: 'Hook, Problem & Solution',
    description: 'Standard UGC format that hooks in the first 2 seconds, explains the pain point, and presents the solution.',
    svml: `<svml>
  <Meta title="Problem & Solution UGC" aspectRatio="9:16" duration="25" />
  <Script>
    <Line id="1" character="Narrator" voice="antoni">If you struggle with video editing, stop doing it manually.</Line>
    <Line id="2" character="Narrator" voice="antoni">Most people waste 5 hours cutting clips and syncing subtitles.</Line>
    <Line id="3" character="Narrator" voice="antoni">Here is how AI agents automate the entire pipeline in 60 seconds.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="face" src="talking_head.mp4" anchor="struggle with" />
    <Media id="m2" type="b-roll" src="frustrated_editor.mp4" anchor="waste 5 hours" />
    <Media id="m3" type="screen_demo" src="software_demo.mp4" anchor="in 60 seconds" />
  </MediaTrack>
  <CaptionTrack preset="glow" highlightColor="#00FFCC" fontSize="42" />
</svml>`
  },
  {
    id: 'myth-buster',
    title: 'Myth Buster / Contrarian',
    description: 'Strong contrarian hook that challenges common beliefs to drive high watch time.',
    svml: `<svml>
  <Meta title="Contrarian Myth" aspectRatio="9:16" duration="20" />
  <Script>
    <Line id="1" character="Host" voice="rachel">Everything you were told about viral algorithms is completely wrong.</Line>
    <Line id="2" character="Host" voice="rachel">It is not about hashtags or posting at 3 PM.</Line>
    <Line id="3" character="Host" voice="rachel">It all comes down to average percentage viewed in the first 3 seconds.</Line>
  </Script>
  <MediaTrack>
    <Media id="m1" type="motion_graphic" graphic="alert" anchor="completely wrong" />
    <Media id="m2" type="b-roll" src="charts_analytics.mp4" anchor="first 3 seconds" />
  </MediaTrack>
  <CaptionTrack preset="kinetic_bold" highlightColor="#FF3366" fontSize="40" />
</svml>`
  }
];

export function parseSvmlClient(svmlString) {
  try {
    let clean = (svmlString || '').trim();
    if (!clean.startsWith('<svml>')) {
      clean = `<svml>${clean}</svml>`;
    }
    const parser = new DOMParser();
    const doc = parser.parseFromString(clean, 'text/xml');
    
    const parseError = doc.querySelector('parsererror');
    if (parseError) {
      throw new Error(parseError.textContent);
    }

    const metaEl = doc.querySelector('Meta');
    const meta = {
      title: metaEl ? (metaEl.getAttribute('title') || 'Viral Video Blueprint') : 'Viral Video Blueprint',
      aspectRatio: metaEl ? (metaEl.getAttribute('aspectRatio') || '9:16') : '9:16',
      duration: metaEl ? parseFloat(metaEl.getAttribute('duration') || '30') : 30
    };

    const script = [];
    const lineEls = doc.querySelectorAll('Script > Line, Line');
    lineEls.forEach((line, idx) => {
      script.push({
        id: line.getAttribute('id') || String(idx + 1),
        character: line.getAttribute('character') || 'Host',
        voice: line.getAttribute('voice') || 'default',
        text: (line.textContent || '').trim()
      });
    });

    const media = [];
    const mediaEls = doc.querySelectorAll('MediaTrack > Media, Media');
    mediaEls.forEach((m, idx) => {
      media.push({
        id: m.getAttribute('id') || `m${idx + 1}`,
        type: m.getAttribute('type') || 'b-roll',
        src: m.getAttribute('src') || '',
        anchor: m.getAttribute('anchor') || ''
      });
    });

    const captionEl = doc.querySelector('CaptionTrack');
    const caption = {
      preset: captionEl ? (captionEl.getAttribute('preset') || 'hormozi') : 'hormozi',
      highlightColor: captionEl ? (captionEl.getAttribute('highlightColor') || '#FFE600') : '#FFE600',
      fontSize: captionEl ? (captionEl.getAttribute('fontSize') || '38') : '38'
    };

    return { meta, script, media, caption };
  } catch (err) {
    // Regex fallback
    const titleMatch = /<Meta[^>]*title=["']([^"']*)["']/.exec(svmlString);
    const aspectMatch = /<Meta[^>]*aspectRatio=["']([^"']*)["']/.exec(svmlString);
    const durMatch = /<Meta[^>]*duration=["']([^"']*)["']/.exec(svmlString);
    
    const lines = [];
    const lineRegex = /<Line[^>]*id=["']?([^"'\s>]+)["']?[^>]*>(.*?)<\/Line>/g;
    let match;
    while ((match = lineRegex.exec(svmlString)) !== null) {
      lines.push({ id: match[1], text: match[2].trim() });
    }

    return {
      meta: {
        title: titleMatch ? titleMatch[1] : 'Viral Video Blueprint',
        aspectRatio: aspectMatch ? aspectMatch[1] : '9:16',
        duration: durMatch ? parseFloat(durMatch[1]) : 30
      },
      script: lines,
      media: [],
      caption: { preset: 'hormozi', highlightColor: '#FFE600' }
    };
  }
}

export default function HypitCloneModal({ isOpen, onClose, onApplyToStudio }) {
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState(DEFAULT_TEMPLATES[0].id);
  const [prompt, setPrompt] = useState('');
  const [svmlCode, setSvmlCode] = useState(DEFAULT_TEMPLATES[0].svml);
  const [parsedData, setParsedData] = useState(() => parseSvmlClient(DEFAULT_TEMPLATES[0].svml));
  const [isLoading, setIsLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Sync / fetch presets on open
  useEffect(() => {
    if (!isOpen) return;

    // Guarantee default data is present immediately
    if (!svmlCode || templates.length === 0) {
      setTemplates(DEFAULT_TEMPLATES);
      setSelectedTemplateId(DEFAULT_TEMPLATES[0].id);
      setSvmlCode(DEFAULT_TEMPLATES[0].svml);
      setParsedData(parseSvmlClient(DEFAULT_TEMPLATES[0].svml));
    }

    const fetchTemplates = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(getApiUrl('/api/hypit/templates'));
        if (res.ok) {
          const json = await res.json();
          if (json.templates && json.templates.length > 0) {
            setTemplates(json.templates);
            const first = json.templates[0];
            setSelectedTemplateId(first.id);
            setSvmlCode(first.svml);
            handleParse(first.svml);
            return;
          }
        }
      } catch (err) {
        console.warn('Backend Hypit API offline, using built-in viral templates.');
      } finally {
        setIsLoading(false);
      }
    };

    fetchTemplates();
  }, [isOpen]);

  const handleParse = async (codeToParse) => {
    // 1. Instantly parse locally for zero lag and full offline support
    const localParsed = parseSvmlClient(codeToParse);
    if (localParsed) {
      setParsedData(localParsed);
    }

    // 2. Optionally enrich with backend parse endpoint if active
    try {
      const res = await fetch(getApiUrl('/api/hypit/parse'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ svml: codeToParse })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.data) {
          setParsedData(data.data);
        }
      }
    } catch (e) {
      // Quietly fall back to client parsed structure
    }
  };

  const handleSelectTemplate = (tmpl) => {
    setSelectedTemplateId(tmpl.id);
    setSvmlCode(tmpl.svml);
    handleParse(tmpl.svml);
  };

  const handleGenerateFromPrompt = async () => {
    if (!prompt.trim()) return;
    setIsGenerating(true);
    setErrorMsg(null);
    try {
      const res = await fetch(getApiUrl('/api/hypit/generate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim(), style: selectedTemplateId })
      });
      if (res.ok) {
        const data = await res.json();
        setSvmlCode(data.svml);
        setParsedData(data.parsed || parseSvmlClient(data.svml));
        return;
      }
      throw new Error('Server generation unavailable');
    } catch (err) {
      // Smart client-side adaptation if backend is unreachable
      const cleanPrompt = prompt.trim();
      const updatedCode = svmlCode
        .replace(/title="[^"]*"/, `title="${cleanPrompt.slice(0, 30).replace(/"/g, '')}"`)
        .replace(/(<Line id="1"[^>]*>)(.*?)(<\/Line>)/, `$1Stop scrolling! ${cleanPrompt}$3`);
      setSvmlCode(updatedCode);
      setParsedData(parseSvmlClient(updatedCode));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(svmlCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleApply = () => {
    if (onApplyToStudio && parsedData) {
      onApplyToStudio({
        svml: svmlCode,
        parsed: parsedData
      });
    }
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto animate-fade">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center text-white shadow-md shadow-sky-500/20">
              <Sparkles size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  AI Video Clone (Hypit SVML)
                </h3>
                <span className="px-2 py-0.5 text-[10px] font-mono font-bold tracking-wider uppercase bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 rounded-md border border-sky-200 dark:border-sky-800">
                  Video-as-Code
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clone viral video structures, anchor b-rolls to speech, and generate mass variants via declarative SVML.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          
          {/* Preset Templates Row */}
          <div>
            <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 mb-2">
              VIRAL BLUEPRINTS
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {templates.map((tmpl) => (
                <button
                  key={tmpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tmpl)}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    selectedTemplateId === tmpl.id
                      ? 'border-sky-500 bg-sky-50/60 dark:bg-sky-950/40 ring-1 ring-sky-500/30'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-850'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between mb-1">
                    <span>{tmpl.title}</span>
                    {selectedTemplateId === tmpl.id && <Check size={14} className="text-sky-500" />}
                  </div>
                  <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                    {tmpl.description}
                  </p>
                </button>
              ))}
            </div>
          </div>

          {/* Prompt to SVML Section */}
          <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 rounded-xl p-4">
            <label className="block text-[11px] font-mono font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 mb-1.5">
              CUSTOM TOPIC OR PROMPT
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="e.g. 3 secret AI websites that save 20 hours every week..."
                className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3.5 py-2 text-xs text-slate-900 dark:text-white outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 font-sans"
              />
              <button
                type="button"
                onClick={handleGenerateFromPrompt}
                disabled={isGenerating || !prompt.trim()}
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-50 rounded-lg flex items-center gap-1.5 transition-colors shrink-0 shadow-sm"
              >
                <Sparkles size={14} />
                <span>{isGenerating ? 'Generating...' : 'Adapt SVML'}</span>
              </button>
            </div>
          </div>

          {/* SVML Code & Live Inspect Split */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            
            {/* Left: Code Editor */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Code2 size={14} />
                  <span>SVML MARKUP</span>
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 flex items-center gap-1 font-mono transition-colors"
                >
                  {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <textarea
                value={svmlCode}
                onChange={(e) => {
                  setSvmlCode(e.target.value);
                  handleParse(e.target.value);
                }}
                rows={12}
                className="w-full bg-slate-950 text-emerald-400 font-mono text-[11px] leading-relaxed p-3.5 rounded-xl border border-slate-800 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/30 resize-none selection:bg-sky-900"
                spellCheck={false}
              />
            </div>

            {/* Right: Structural Breakdown */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Layers size={14} />
                <span>COMPILED STRUCTURE</span>
              </span>

              <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-4 h-[252px] overflow-y-auto space-y-3">
                {parsedData ? (
                  <>
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {parsedData.meta?.title || 'Untitled Project'}
                      </span>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {parsedData.meta?.duration}s | {parsedData.meta?.aspectRatio}
                      </span>
                    </div>

                    {/* Dialogue Lines */}
                    <div>
                      <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">
                        SCRIPT LINES ({parsedData.script?.length || 0})
                      </span>
                      <div className="space-y-1">
                        {parsedData.script?.map((line) => (
                          <div
                            key={line.id}
                            className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/80 px-2.5 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800 flex items-start gap-2"
                          >
                            <span className="font-mono text-[10px] text-sky-500 mt-0.5 shrink-0">
                              #{line.id}
                            </span>
                            <span className="line-clamp-2">{line.text}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Anchored Media Track */}
                    <div>
                      <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider block mb-1">
                        ANCHORED MEDIA ({parsedData.media?.length || 0})
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {parsedData.media?.map((m) => (
                          <span
                            key={m.id}
                            className="inline-flex items-center gap-1 text-[10px] font-mono bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 px-2 py-0.5 rounded-md"
                          >
                            <FileVideo size={10} />
                            <span>{m.type}: "{m.anchor}"</span>
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Caption Preset */}
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[10px] font-mono font-bold text-slate-400 uppercase">
                        SUBTITLES:
                      </span>
                      <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded">
                        Style: {parsedData.caption?.preset} ({parsedData.caption?.highlightColor})
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400">
                    No structure compiled yet
                  </div>
                )}
              </div>
            </div>

          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 p-3 text-xs text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40">
          <div className="text-xs text-slate-500 font-medium">
            Compiled into ShortsCraft Remotion 9:16 timeline.
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="px-4 py-2 text-xs font-semibold text-white bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 rounded-lg flex items-center gap-1.5 shadow-md shadow-sky-600/20 transition-all"
            >
              <Check size={14} />
              <span>Load into Studio Timeline</span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}

