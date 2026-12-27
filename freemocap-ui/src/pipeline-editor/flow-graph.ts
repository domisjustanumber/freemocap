// The config drawn as cards and wires. `frame` and the outputs card are views of the config's
// reserved source and its `outputs` block, not nodes of the config.
import type {Edge, Node} from '@xyflow/react';
import {nodeLook, portColour, titleOf} from './node-look';
import {type Grammar, inputItems, nodeModel, type NodeType, parseRef, type PipelineConfig, type Problem, refType} from './pipeline-model';

export const OUTPUTS_ID = '__outputs';

/** `portType` is one port type, or the accepted types joined with ` | `. */
export interface CardPort {name: string; portType: string; required: boolean}
export interface CardData extends Record<string, unknown> {
    kind: 'source' | 'stage' | 'sink';
    title: string;
    subtitle: string;
    colour: string;
    icon?: string;
    inputs: CardPort[];
    outputs: CardPort[];
    /** The catalog has no node type of this name. */
    broken: boolean;
    problems: Problem[];
    /** A param of the node type can change during a run. */
    live: boolean;
    /** A read-only line under the head, for example the model of an `onnx_model` node. */
    detail?: string;
    /** The node's description: the card's hover tip, after its problems. */
    description?: string;
}

/** The model an inference node runs, shown on its card. */
const modelOf = (node: PipelineConfig['nodes'][number], type: NodeType | undefined, models: Grammar['models']) =>
    type?.model_param ? nodeModel(node, type, models)?.name || String(node.params?.[type.model_param] ?? 'no model chosen') : undefined;
export interface WireData extends Record<string, unknown> {
    /** The node and input of the reference, or the output name for a wire into the outputs card. */
    target: string;
    input: string;
    index: number;
    output?: string;
    prev: boolean;
}

export type CardNode = Node<CardData, 'card'>;
export type Wire = Edge<WireData>;

const port = (name: string, portType: string, required = false): CardPort => ({name, portType, required});

/** The ports of a node; a node type the catalog lacks gets the ports its references use. */
function ports(config: PipelineConfig, grammar: Grammar, node: PipelineConfig['nodes'][number]) {
    const type = grammar.types.get(node.type);
    const used = new Set([...config.nodes.flatMap(item => inputItems(item).map(([, ref]) => ref)), ...Object.values(config.outputs)]
        .map(parseRef).filter(ref => ref?.node === node.id).map(ref => ref!.port));
    // A known model gives only its own outputs; another output that a wire uses still shows, so the wire has a place.
    const gives = nodeModel(node, type, grammar.models)?.outputs;
    // An output with two or more port types shows the one its inputs give it, once they do.
    if (type) return {
        inputs: type.inputs.map(item => port(item.name, item.port_types.join(' | '), item.required)),
        outputs: type.outputs.filter(item => !gives || gives.includes(item.name) || used.has(item.name)).map(item => port(item.name, refType(config, grammar, `${node.id}.${item.name}`) ?? item.port_types.join(' | '))),
    };
    return {inputs: [...new Set(inputItems(node).map(([name]) => name))].map(name => port(name, 'unknown')),
        outputs: [...used].map(name => port(name, 'unknown'))};
}

/** `catalogReady` false: the catalog has not arrived, so no node is marked unknown yet. */
export function toFlow(config: PipelineConfig, grammar: Grammar, problems: Problem[], catalogReady: boolean) {
    const {types, format} = grammar;
    const card = (id: string, data: CardData): CardNode => ({id, type: 'card', position: {x: 0, y: 0}, data,
        deletable: data.kind === 'stage'});
    const nodes: CardNode[] = [
        ...(format.frame ? [card(format.frame, {kind: 'source', title: titleOf(format.frame), subtitle: 'camera frame', colour: portColour('image'), inputs: [],
            outputs: Object.entries(format.frame_ports).map(([name, portType]) => port(name, portType)), broken: false, problems: [], live: false})] : []),
        ...config.nodes.map(node => {
            const type = types.get(node.type);
            const look = nodeLook(node, grammar);
            return card(node.id, {kind: 'stage', title: titleOf(node.id, look.name), subtitle: look.name, colour: look.colour, icon: look.icon, ...ports(config, grammar, node), broken: catalogReady && !type,
                problems: problems.filter(problem => problem.node_id === node.id),
                live: !!type?.params.some(param => param.set_during_run), detail: modelOf(node, type, grammar.models), description: node.description});
        }),
        card(OUTPUTS_ID, {kind: 'sink', title: 'Outputs', subtitle: 'pipeline result', colour: portColour('image'),
            // A key the block must not have still shows, so its wire and its problem have a place.
            inputs: [...new Set([...Object.keys(format.output_types), ...Object.keys(config.outputs)])]
                .map(name => port(name, format.output_types[name] ?? 'unknown')),
            outputs: [], broken: false, problems: problems.filter(problem => problem.rule?.startsWith('V-pipeline.outputs-')), live: false}),
    ];
    const wire = (id: string, ref: string, target: string, targetHandle: string, data: WireData): Wire[] => {
        const parsed = parseRef(ref);
        if (!parsed) return [];
        return [{id, source: parsed.node, sourceHandle: parsed.port, target, targetHandle, data,
            className: parsed.prev ? 'pg-wire pe-wire prev' : 'pg-wire pe-wire',
            style: {stroke: portColour(refType(config, grammar, ref))}}];
    };
    const edges: Wire[] = [
        ...config.nodes.flatMap(node => inputItems(node).flatMap(([input, ref], index) =>
            wire(`${node.id}|${input}|${index}`, ref, node.id, input, {target: node.id, input, index, prev: ref.endsWith('@prev')}))),
        ...Object.entries(config.outputs).flatMap(([name, ref]) =>
            wire(`${OUTPUTS_ID}|${name}`, ref, OUTPUTS_ID, name, {target: OUTPUTS_ID, input: name, index: 0, output: name, prev: false})),
    ];
    return {nodes, edges};
}

/** The same-frame edges the layout uses: `@prev` wires point backwards, so they would fold the graph. */
export const layoutEdges = (edges: Wire[]) => edges.filter(edge => !edge.data?.prev);
