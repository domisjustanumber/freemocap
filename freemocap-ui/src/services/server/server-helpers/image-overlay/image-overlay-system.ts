// image-overlay-system.ts
//
// The base of the camera overlay renderers. A renderer draws on the context that it is given (the draw callback of
// the shared tile, in upright image pixels); it has no canvas of its own and draws no image.

export interface DrawStyle {
    pointColor: string;
    pointStroke: string;
    pointRadius: number;
    lineColor: string;
    lineWidth: number;
    labelColor: string;
    labelStroke: string;
    labelFontSize: number;
    showLabels: boolean;
}

export abstract class BaseOverlayRenderer {
    /** The context of the current draw call; set by the draw method of the subclass. */
    protected ctx!: CanvasRenderingContext2D;

    /** Scale from overlay coordinate space (image_width/image_height of the observation) to the shown image. */
    protected scaleX: number = 1;
    protected scaleY: number = 1;

    /** The dark outline of overlay text. Scene data: the overlay canvas cannot read CSS tokens. */
    protected readonly TEXT_STROKE = '#111';

    /** Use `ctx` for this draw call, with the scale from the overlay space to `width` x `height` image pixels. */
    protected begin(ctx: CanvasRenderingContext2D, width: number, height: number,
                    overlayImageWidth?: number, overlayImageHeight?: number): void {
        this.ctx = ctx;
        const known = !!overlayImageWidth && !!overlayImageHeight && overlayImageWidth > 0 && overlayImageHeight > 0;
        this.scaleX = known ? width / overlayImageWidth! : 1;
        this.scaleY = known ? height / overlayImageHeight! : 1;
    }

    /** Draw text with stroke (outline). */
    protected drawText(
        text: string,
        x: number,
        y: number,
        fontSize: number,
        fillColor: string,
        strokeColor: string,
        strokeWidth: number,
        fontWeight: string = 'normal'
    ): void {
        this.ctx.font = `${fontWeight} ${fontSize}px 'Inter Variable', sans-serif`;
        this.ctx.textBaseline = 'middle';

        this.ctx.strokeStyle = strokeColor;
        this.ctx.lineWidth = strokeWidth + 2;
        this.ctx.strokeText(text, x, y);

        this.ctx.fillStyle = fillColor;
        this.ctx.fillText(text, x, y);
    }
}
