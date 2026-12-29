import { useState } from 'react';
import { flushOutbox } from '../dbService';
import { isStorageOk } from '../lib/saveOutbox';
import { useUnsavedLabels } from '../lib/useUnsavedLabels';

/** 有进度迟迟没存上云端时，如实告诉孩子；存上后自动消失 */
export function SaveStatusBanner() {
  const labels = useUnsavedLabels();
  const [busy, setBusy] = useState(false);

  if (labels.length === 0) return null;
  const safe = isStorageOk();
  return (
    <div className="save-status" role="status">
      <span>
        <strong>
          还有 {labels.length} 项没存到云端：{labels.slice(0, 3).join('、')}
          {labels.length > 3 ? '等' : ''}。
        </strong>
        {safe
          ? '已经存在这台设备上，不会丢，连上网会自动补存。可以继续做题。'
          : '这台设备的存储空间也满了，请先不要刷新或关闭页面，叫爸爸妈妈来看一下。'}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void flushOutbox().finally(() => setBusy(false));
        }}
      >
        {busy ? '正在重试…' : '现在重试'}
      </button>
    </div>
  );
}
