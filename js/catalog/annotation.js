import { N, F, slug } from './helpers.js';

export default [
  N('note.note', 'Note / Comment', 'notes', {
    icon: '\u270E', shape: 'note', w: 220, in: [], out: [], kw: ['sticky', 'comment', 'remark', 'todo', 'annotation'],
    fields: [F.area('text', 'Text', '', '')],
  }),
  N('note.group', 'Group / Frame', 'notes', {
    icon: '\u25A1', shape: 'group', w: 340, in: [], out: [], kind: 'group', kw: ['container', 'frame', 'section', 'region', 'lane', 'swimlane'],
  }),
  N('note.label', 'Text Label', 'notes', {
    icon: 'T', shape: 'label', w: 160, in: [], out: [], kw: ['title', 'heading', 'caption', 'text'],
  }),
  N('note.image', 'Image / Link', 'notes', {
    icon: '\u25A8', shape: 'image', w: 200, in: [], out: [], kw: ['picture', 'screenshot', 'url', 'hyperlink', 'reference', 'diagram'],
    fields: [F.text('url', 'URL (https:// or image)', 'https://example.com/diagram.png')],
  }),
  N('note.custom', 'Custom Node', 'notes', {
    icon: '\u2606', kw: ['user defined', 'generic', 'blank', 'custom'],
    ports: (d) => {
      const n = Math.max(0, Math.min(6, d.inputs == null ? 1 : +d.inputs));
      const outs = String(d.outputs == null ? 'next' : d.outputs).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 8);
      return {
        in: Array.from({ length: n }, (_, i) => (i ? `in${i + 1}` : 'in')),
        out: outs.map((s, i) => `${slug(s) || 'o' + i}|${s === 'next' ? '' : s}`),
      };
    },
    fields: [F.num('inputs', 'Inputs', 1, 0, 6), F.text('outputs', 'Outputs (comma separated)', 'next, error', 'next'), F.text('text', 'Description', '')],
    summary: (d) => d.text || '',
  }),
];
