import React from 'react';
import { InlineSettings } from '@/ui/InlineSettings';

export const App: React.FC = () => {
  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-lg mx-auto space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white flex items-center justify-center font-bold text-base shadow-xs">
            译
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">SuiLingo 设置</h1>
            <p className="text-xs text-slate-500">页面内划词阅读与单快捷键原地翻译助手</p>
          </div>
        </div>
        <InlineSettings standalone />
      </div>
    </div>
  );
};
