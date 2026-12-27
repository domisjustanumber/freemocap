// How a node type looks to people: its name, its section, its colour and its icon. The names and the sections come from Tracker.
import type {CSSProperties, ReactNode} from 'react';
import {type Grammar, type NodeType, nodeModel, type PipelineNode} from './pipeline-model';

const PORT_COLOURS: Record<string, string> = {image: 'var(--pipeline-frame)', boxes: 'var(--pipeline-boxes)',
    keypoints: 'var(--pipeline-keypoints)', flag: 'var(--pipeline-flow)'};
export const portColour = (portType: string | undefined) => (portType && PORT_COLOURS[portType]) || 'var(--color-text-muted)';
const FAMILY_COLOURS: Record<string, string> = {boxes: PORT_COLOURS.boxes, keypoints: PORT_COLOURS.keypoints, flow: PORT_COLOURS.flag};

/** The order of the sections. A family that is not here comes last. */
const FAMILIES = ['detectors', 'boxes', 'keypoints', 'flow'];
const place = (family: string) => (FAMILIES.indexOf(family) + 1) || FAMILIES.length + 1;
export const familiesOf = (items: PaletteItem[]) => [...new Set(items.map(item => item.type.family))].sort((a, b) => place(a) - place(b));

/** One line of the list "Add a node". A type whose model decides its output has a line for each output. */
export interface PaletteItem {key: string; type: NodeType; name: string; output?: string}
export const paletteItems = (types: NodeType[]): PaletteItem[] => types.flatMap((type): PaletteItem[] => {
    const names = Object.entries(type.model_names ?? {});
    return names.length ? names.map(([output, name]) => ({key: `${type.type}.${output}`, type, name, output})) : [{key: type.type, type, name: type.name}];
});

/** A detector has the colour of what it gives. `output` is the output that the model of the node gives, when that is known. */
export function typeColour(type: NodeType | undefined, output?: string) {
    if (!type) return portColour(undefined);
    if (type.family !== 'detectors') return FAMILY_COLOURS[type.family] ?? portColour(undefined);
    return portColour(output ?? (type.outputs.length === 1 ? type.outputs[0].port_types[0] : undefined));
}

export function nodeLook(node: PipelineNode, {types, models}: Grammar) {
    const type = types.get(node.type);
    const output = nodeModel(node, type, models)?.outputs[0];
    return {name: (output && type?.model_names?.[output]) || type?.name || node.type, colour: typeColour(type, output), icon: iconKey(node.type, output)};
}

/** The id of a node as a title: `points_box` gives "Points box". An id made from the `name` of its type keeps the letters of that name. */
export const titleOf = (id: string, name = '') => {
    const words = id.replace(/[_-]+/g, ' ').trim();
    return name && words.startsWith(name.toLowerCase()) ? name + words.slice(name.length) : words.charAt(0).toUpperCase() + words.slice(1);
};

export const iconKey = (type: string, output?: string) => output ? `${type}.${output}` : type;
const BOX = <rect x="4" y="4" width="16" height="16" rx="2"/>;
const ICONS: Record<string, ReactNode> = {
    'onnx_model.boxes': <><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><rect x="8.5" y="8.5" width="7" height="7" rx="1"/></>,
    'onnx_model.keypoints': <><circle cx="5" cy="17" r="2"/><circle cx="10" cy="7" r="2"/><circle cx="15" cy="14" r="2"/><circle cx="20" cy="6" r="2"/><path d="M6 15.2l3.1-6.4M11.2 8.6l2.6 3.8M16 12.2l3-4.4"/></>,
    mediapipe_tasks: <path d="M5 19V5l7 9 7-9v14"/>,
    boxes_from_points: <>{BOX}<path d="M9 9h.01M15 10h.01M11 15h.01"/></>,
    hold_boxes: <>{BOX}<path d="M10 9v6M14 9v6"/></>,
    smooth_boxes: <>{BOX}<path d="M7 13c1.7-4 3.3-4 5-1s3.3 3 5-1"/></>,
    assign_keypoints: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/>,
    merge: <path d="M5 4c0 6 7 4 7 10M19 4c0 6-7 4-7 10M12 14v6M9 17l3 3 3-3"/>,
    associate: <><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10.5" r="1.8"/><path d="M6 16a2.5 2.5 0 0 1 5 0M14.5 10H18M14.5 14H18"/></>,
    smooth_keypoints: <path d="M3 12c3-9 6-9 9 0s6 9 9 0"/>,
    redetect_trigger: <path d="M20 11a8 8 0 0 0-14.5-3.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5"/>,
    flag_when: <path d="M6 21V4h11l-2.5 4L17 12H6"/>,
    gate: <path d="M5 21V4M19 21V4M5 8h14M5 14h14M10 8v6M14 8v6"/>,
    first_of: <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5"/>,
};
const OTHER = <circle cx="12" cy="12" r="7"/>;

export const NodeIcon = ({icon}: {icon: string}) => <svg className="pe-icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[icon] ?? OTHER}</svg>;
export const colourStyle = (colour: string) => ({'--pe-colour': colour}) as CSSProperties;
