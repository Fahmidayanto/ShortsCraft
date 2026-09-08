import React, { useState, useEffect } from 'react';
import { Key, Eye, EyeOff, Check, Cpu, Globe, Server, CheckCircle2, AlertCircle, Loader2, RefreshCw } from 'lucide-react';

const PROVIDER_PRESETS = {
  gemini: {
    name: 'Google Gemini',
    badge: 'Cloud AI',
    defaultUrl: '',
    defaultModel: 'gemini-2.5-flash',
    requiresKey: true,
    keyPlaceholder: 'AIzaSy...',
    keyLabel: 'Gemini API Key',
    helperText: 'Dapatkan free API key di Google AI Studio.',
    helperLink: 'https://aistudio.google.com/app/apikey',
  },
  ollama: {
    name: 'Ollama',
    badge: 'Local Free',
    defaultUrl: 'http://localhost:11434/v1',
    defaultModel: 'llama3.1:8b',
    requiresKey: false,
    keyPlaceholder: 'ollama (opsional)',
    keyLabel: 'API Key (Opsional)',
    helperText: 'Pastikan Ollama berjalan di host. Docker backend otomatis translate localhost.',
    helperLink: 'https://ollama.com',
  },
  openai: {
    name: 'OpenAI',
    badge: 'GPT-4o mini',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    keyLabel: 'OpenAI API Key',
    helperText: 'Gunakan OpenAI API Key resmi.',
    helperLink: 'https://platform.openai.com/api-keys',
  },
  openrouter: {
    name: 'OpenRouter',
    badge: 'Multi-Model',
    defaultUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'meta-llama/llama-3.1-8b-instruct',
    requiresKey: true,
    keyPlaceholder: 'sk-or-...',
    keyLabel: 'OpenRouter API Key',
    helperText: 'Akses ratusan model open-source via OpenRouter.',
    helperLink: 'https://openrouter.ai/keys',
  },
  groq: {
    name: 'Groq',
    badge: 'Ultra-Fast',
    defaultUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.1-8b-instant',
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    keyLabel: 'Groq API Key',
    helperText: 'Inference ultra-cepat dengan LPU.',
    helperLink: 'https://console.groq.com/keys',
  },
  custom: {
    name: 'Custom',
    badge: 'OpenAI-Compatible',
    defaultUrl: 'http://localhost:1234/v1',
    defaultModel: '',
    requiresKey: false,
    keyPlaceholder: 'api-key (jika diperlukan)',
    keyLabel: 'API Key',
    helperText: 'Kompatibel dengan LM Studio, vLLM, llama.cpp, atau server kustom lainnya.',
    helperLink: '',
  },
};

export default function KeyInput({
  onKeySet,
  savedKey,
  llmProvider: propProvider,
  onProviderChange,
  llmBaseUrl: propBaseUrl,
  onBaseUrlChange,
  llmModel: propModel,
  onModelChange,
  llmApiKey: propApiKey,
  onLlmApiKeyChange,
}) {
  const [provider, setProvider] = useState(() => propProvider || localStorage.getItem('llm_provider') || 'gemini');
  const [geminiKey, setGeminiKey] = useState(savedKey || localStorage.getItem('gemini_key') || '');
  const [baseUrl, setBaseUrl] = useState(() => propBaseUrl || localStorage.getItem('llm_base_url') || PROVIDER_PRESETS.gemini.defaultUrl);
  const [model, setModel] = useState(() => propModel || localStorage.getItem('llm_model') || PROVIDER_PRESETS.gemini.defaultModel);
  const [apiKeyVal, setApiKeyVal] = useState(() => propApiKey || localStorage.getItem('llm_api_key') || '');

  const [isVisible, setIsVisible] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null); // { ok: boolean, message: string }

  // Sync external savedKey
  useEffect(() => {
    if (savedKey !== undefined && savedKey !== geminiKey) {
      setGeminiKey(savedKey);
    }
  }, [savedKey]);

  // Handle provider switch
  const handleSelectProvider = (key) => {
    setProvider(key);
    setIsSaved(false);
    setTestResult(null);

    const preset = PROVIDER_PRESETS[key];
    if (key === 'gemini') {
      // Keep existing gemini key
    } else {
      if (!baseUrl || Object.values(PROVIDER_PRESETS).some(p => p.defaultUrl === baseUrl)) {
        setBaseUrl(preset.defaultUrl);
      }
      if (!model || Object.values(PROVIDER_PRESETS).some(p => p.defaultModel === model)) {
        setModel(preset.defaultModel);
      }
    }

    if (onProviderChange) onProviderChange(key);
  };

  const handleSave = () => {
    // Save to localStorage
    localStorage.setItem('llm_provider', provider);
    if (provider === 'gemini') {
      localStorage.setItem('gemini_key', geminiKey.trim());
      if (onKeySet) onKeySet(geminiKey.trim());
    } else {
      localStorage.setItem('llm_base_url', baseUrl.trim());
      localStorage.setItem('llm_model', model.trim());
      localStorage.setItem('llm_api_key', apiKeyVal.trim());
      // Also notify parent
      if (onBaseUrlChange) onBaseUrlChange(baseUrl.trim());
      if (onModelChange) onModelChange(model.trim());
      if (onLlmApiKeyChange) onLlmApiKeyChange(apiKeyVal.trim());
    }
    if (onProviderChange) onProviderChange(provider);
    setIsSaved(true);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);

    const payload = {
      provider,
      base_url: provider === 'gemini' ? null : baseUrl.trim(),
      model: provider === 'gemini' ? null : (model.trim() || undefined),
      api_key: provider === 'gemini' ? geminiKey.trim() : (apiKeyVal.trim() || undefined),
    };

    try {
      const res = await fetch('/api/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setTestResult({ ok: true, message: data.message || 'Koneksi berhasil diverifikasi!' });
      } else {
        setTestResult({ ok: false, message: data.error || 'Verifikasi gagal. Periksa URL atau API Key.' });
      }
    } catch (err) {
      setTestResult({ ok: false, message: `Koneksi gagal: ${err.message}` });
    } finally {
      setTesting(false);
    }
  };

  const isConfigValid = provider === 'gemini' ? geminiKey.trim().length > 0 : baseUrl.trim().length > 0;
  const currentPreset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;

  return (
    <div className="card bg-white p-5 sm:p-6 mb-6 rounded-2xl border border-[#0f172a]/[0.08] shadow-[0_4px_20px_rgba(15,23,42,0.03)] animate-fade">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#0284c7]/10 text-[#0284c7] flex items-center justify-center shrink-0">
            <Cpu size={18} />
          </div>
          <div>
            <h2 className="font-bold text-base text-[#020617]">AI &amp; LLM Engine</h2>
            <p className="text-[11px] text-[#64748b]">Engine analisis transkrip dan penentuan viral moment klip.</p>
          </div>
        </div>
        {isConfigValid ? (
          <span className="badge-ok flex items-center gap-1.5">
            <Check size={12} /> Ready ({currentPreset.name})
          </span>
        ) : (
          <span className="badge-warn">Setup Required</span>
        )}
      </div>

      {/* Provider Selector */}
      <div className="mb-5">
        <label className="block text-xs font-semibold text-[#475569] uppercase tracking-wider mb-2">
          Pilih Provider LLM
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {Object.entries(PROVIDER_PRESETS).map(([key, p]) => {
            const isSelected = provider === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectProvider(key)}
                className={`p-3 rounded-xl border text-left transition-all relative ${
                  isSelected
                    ? 'border-[#0284c7] bg-[#0284c7]/[0.06] shadow-xs'
                    : 'border-[#0f172a]/10 bg-slate-50/60 hover:bg-slate-100/80'
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-bold ${isSelected ? 'text-[#0284c7]' : 'text-[#020617]'}`}>
                    {p.name}
                  </span>
                  {isSelected && <Check size={13} className="text-[#0284c7]" />}
                </div>
                <span className="text-[10px] font-mono text-[#64748b]">{p.badge}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Dynamic Fields */}
      <div className="space-y-4 pt-2 border-t border-[#0f172a]/[0.06]">
        {provider === 'gemini' ? (
          <div>
            <label className="block text-xs font-semibold text-[#475569] mb-1.5">
              Gemini API Key
            </label>
            <div className="relative">
              <input
                type={isVisible ? 'text' : 'password'}
                value={geminiKey}
                onChange={(e) => {
                  const val = e.target.value;
                  setGeminiKey(val);
                  setIsSaved(false);
                  setTestResult(null);
                  localStorage.setItem('gemini_key', val.trim());
                  if (onKeySet) onKeySet(val.trim());
                }}
                placeholder="AIzaSy..."
                className="input-field pr-12 font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
              />
              <button
                type="button"
                onClick={() => setIsVisible(!isVisible)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#020617] transition-colors"
              >
                {isVisible ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-semibold text-[#475569] mb-1.5">
                Base URL (OpenAI-compatible)
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => {
                  const val = e.target.value;
                  setBaseUrl(val);
                  setIsSaved(false);
                  setTestResult(null);
                  localStorage.setItem('llm_base_url', val.trim());
                  if (onBaseUrlChange) onBaseUrlChange(val.trim());
                }}
                placeholder="http://localhost:11434/v1"
                className="input-field font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#475569] mb-1.5">
                  Model Name
                </label>
                <input
                  type="text"
                  value={model}
                  onChange={(e) => {
                    const val = e.target.value;
                    setModel(val);
                    setIsSaved(false);
                    setTestResult(null);
                    localStorage.setItem('llm_model', val.trim());
                    if (onModelChange) onModelChange(val.trim());
                  }}
                  placeholder="e.g. llama3.1:8b, gpt-4o-mini"
                  className="input-field font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#475569] mb-1.5">
                  {currentPreset.keyLabel}
                </label>
                <div className="relative">
                  <input
                    type={isVisible ? 'text' : 'password'}
                    value={apiKeyVal}
                    onChange={(e) => {
                      const val = e.target.value;
                      setApiKeyVal(val);
                      setIsSaved(false);
                      setTestResult(null);
                      localStorage.setItem('llm_api_key', val.trim());
                      if (onLlmApiKeyChange) onLlmApiKeyChange(val.trim());
                    }}
                    placeholder={currentPreset.keyPlaceholder}
                    className="input-field pr-12 font-mono bg-white border border-[#0f172a]/15 text-[#020617] rounded-xl focus:border-[#0284c7]"
                  />
                  <button
                    type="button"
                    onClick={() => setIsVisible(!isVisible)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748b] hover:text-[#020617] transition-colors"
                  >
                    {isVisible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* Helper Note */}
        <p className="text-xs text-[#64748b] leading-relaxed">
          {currentPreset.helperText}{' '}
          {currentPreset.helperLink && (
            <a
              href={currentPreset.helperLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0284c7] font-semibold hover:underline inline-block"
            >
              Dokumentasi &rarr;
            </a>
          )}
        </p>

        {/* Live Test Feedback */}
        {testResult && (
          <div
            className={`flex items-start gap-2.5 text-xs p-3 rounded-xl border animate-fade ${
              testResult.ok
                ? 'text-[#059669] bg-[#ecfdf5] border-[#059669]/20'
                : 'text-[#e11d48] bg-[#fff1f2] border-[#e11d48]/20'
            }`}
          >
            {testResult.ok ? (
              <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
            ) : (
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
            )}
            <span className="font-medium break-all">{testResult.message}</span>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#0f172a]/[0.06]">
          <button
            type="button"
            onClick={handleTestConnection}
            disabled={testing || !isConfigValid}
            className="btn-quiet py-2 px-4 text-xs font-semibold rounded-xl flex items-center gap-1.5 disabled:opacity-50"
          >
            {testing ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Menguji koneksi...
              </>
            ) : (
              <>
                <RefreshCw size={14} /> Test Connection
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={!isConfigValid || isSaved}
            className={isSaved ? 'badge-ok px-4 py-2 cursor-default flex items-center gap-1.5' : 'btn-primary py-2 px-5 text-xs'}
          >
            {isSaved ? (
              <>
                <Check size={14} /> Tersimpan
              </>
            ) : (
              'Simpan Konfigurasi'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
