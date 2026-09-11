import React from 'react';
import { BarChart3, TrendingUp, Eye, Video, Youtube, ExternalLink, ArrowUpRight } from 'lucide-react';
import SocialAnalyticsCard from './SocialAnalyticsCard';

export default function AnalyticsView({ onOpenYouTubeStudio, onOpenProjects }) {
  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 md:p-8 animate-fade space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-[#0f172a]/[0.08]">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-mono font-bold uppercase tracking-[1.5px] text-[#64748b]">ANALYSIS · PERFORMA KONTEN</span>
          </div>
          <h1 className="text-2xl font-bold text-[#020617] tracking-tight flex items-center gap-2.5">
            <BarChart3 className="text-[#0284c7]" size={24} />
            Analytics &amp; Performance
          </h1>
          <p className="text-xs text-[#64748b] mt-1">
            Pantau impresi video, statistik views, dan performa distribusi klip viral Anda.
          </p>
        </div>

        {onOpenYouTubeStudio && (
          <button
            type="button"
            onClick={onOpenYouTubeStudio}
            className="py-2 px-3.5 bg-white border border-[#0f172a]/10 hover:border-[#0284c7]/40 text-[#0f172a] rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors shadow-xs self-start sm:self-auto"
          >
            <Youtube size={15} className="text-[#e11d48]" />
            Buka YouTube Studio
          </button>
        )}
      </div>

      {/* Social Analytics Card (Real API Data from /api/social/analytics/*) */}
      <div className="space-y-4">
        <SocialAnalyticsCard />
      </div>

      {/* Analytics Channels Banner */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-[#0f172a]/[0.08] rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                <Youtube size={16} />
              </div>
              <h3 className="text-sm font-bold text-[#020617]">YouTube Channel Studio</h3>
            </div>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Analisis performa thumbnail, optimasi judul dan deskripsi berbasis AI untuk memaksimalkan Click-Through Rate (CTR).
            </p>
          </div>
          {onOpenYouTubeStudio && (
            <button
              type="button"
              onClick={onOpenYouTubeStudio}
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284c7] hover:underline"
            >
              Kunjungi YouTube Studio <ArrowUpRight size={14} />
            </button>
          )}
        </div>

        <div className="bg-white border border-[#0f172a]/[0.08] rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <div className="w-8 h-8 rounded-lg bg-sky-50 text-[#0284c7] flex items-center justify-center">
                <Video size={16} />
              </div>
              <h3 className="text-sm font-bold text-[#020617]">Project History &amp; Exports</h3>
            </div>
            <p className="text-xs text-[#64748b] leading-relaxed">
              Lihat seluruh riwayat klip video yang pernah Anda ekstrak dan unduh kembali video beresolusi tinggi.
            </p>
          </div>
          {onOpenProjects && (
            <button
              type="button"
              onClick={onOpenProjects}
              className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0284c7] hover:underline"
            >
              Open My Projects <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

