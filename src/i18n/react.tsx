import { Fragment, type ReactNode } from 'react';
import { t, type MessageKey } from './index';

/**
 * Translate a sentence that embeds React elements: `{name}` placeholders are
 * replaced by the given nodes, so word order can differ between languages
 * ("Weekly average: <b>5h</b> per day" vs «میانگین هفتگی: روزی <b>۵ ساعت</b>»).
 */
export function tx(key: MessageKey, nodes: Record<string, ReactNode>): ReactNode {
  return t(key)
    .split(/(\{\w+\})/g)
    .map((part, i) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      return (
        <Fragment key={i}>{name !== undefined && name in nodes ? nodes[name] : part}</Fragment>
      );
    });
}
