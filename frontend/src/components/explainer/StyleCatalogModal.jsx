import { useMemo, useState } from 'react';
import { Search, Layers } from 'lucide-react';
import Modal from '../ui/Modal';

export default function StyleCatalogModal({ isOpen, onClose, styles, categories, selectedId, onSelect }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (styles || []).filter((style) => {
      if (category && style.category !== category) return false;
      if (!q) return true;
      const blob = [style.id, style.name, style.description, ...(style.tags || [])].join(' ').toLowerCase();
      return blob.includes(q);
    });
  }, [styles, query, category]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Style catalog"
      eyebrow={`${styles?.length || 0} STYLES`}
      size="xl"
    >
      <div className="space-y-4">
        <div className="relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search styles by name, tag, or technique"
            className="input-field w-full pl-9"
            aria-label="Search styles"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCategory('')}
            className={`btn-ghost text-xs ${category === '' ? 'border-brass text-brass' : ''}`}
          >
            all categories
          </button>
          {(categories || []).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`btn-ghost text-xs ${category === cat ? 'border-brass text-brass' : ''}`}
            >
              {cat.toLowerCase()}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {visible.map((style) => {
            const active = style.id === selectedId;
            return (
              <button
                key={style.id}
                type="button"
                onClick={() => { onSelect(style); onClose(); }}
                className={`card card-hover text-left p-4 space-y-2 ${active ? 'border-brass' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink truncate">{style.name}</p>
                    <p className="text-xs text-muted font-mono truncate">{style.id}</p>
                  </div>
                  <span className="readout shrink-0">{style.engine === 'threejs' ? 'THREE.JS' : 'CANVAS'}</span>
                </div>
                <p className="text-xs text-ink2 line-clamp-2">{style.description}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="eyebrow !mb-0">{style.category}</span>
                  {(style.aspect_support || []).map((ratio) => (
                    <span key={ratio} className="readout">{ratio.replace(':', 'x')}</span>
                  ))}
                </div>
              </button>
            );
          })}
          {!visible.length && (
            <div className="col-span-full py-10 text-center text-sm text-muted">
              <Layers size={20} className="mx-auto mb-2" />
              No styles match this search.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
