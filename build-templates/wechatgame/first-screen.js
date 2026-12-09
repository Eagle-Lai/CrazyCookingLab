// This runs on the WeChat screen canvas before the engine and asset bundles load.
const coverPath = 'wechat-loading.jpg';
let gl, program, vertices, texture, position, crop;
let photoAspect = 0;
let progress = 0;
let handedOff = false;

function shader(type, source) {
    const result = gl.createShader(type);
    gl.shaderSource(result, source);
    gl.compileShader(result);
    return result;
}

function prepareCover(image) {
    const vertex = shader(gl.VERTEX_SHADER, [
        'attribute vec2 pos; uniform vec2 crop; varying vec2 uv;',
        'void main() { gl_Position = vec4(pos, 0., 1.);',
        'uv = .5 + vec2(pos.x, -pos.y) * .5 * crop; }',
    ].join('\n'));
    const fragment = shader(gl.FRAGMENT_SHADER, [
        'precision mediump float; varying vec2 uv; uniform sampler2D cover;',
        'void main() { gl_FragColor = texture2D(cover, uv); }',
    ].join('\n'));
    program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    position = gl.getAttribLocation(program, 'pos');
    crop = gl.getUniformLocation(program, 'crop');
    vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    photoAspect = image.width / image.height;
}

function draw(progress) {
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.98, 0.91, 0.79, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (photoAspect) {
        const ratio = (w / h) / photoAspect;
        gl.useProgram(program);
        gl.uniform2f(crop, Math.min(1, ratio), Math.min(1, 1 / ratio));
        gl.enableVertexAttribArray(position);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    const width = Math.round(w * 0.6), height = Math.max(3, Math.round(h * 0.004));
    const x = Math.round((w - width) / 2), y = Math.round(h * 0.1);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x, y, width, height);
    gl.clearColor(0.47, 0.23, 0.12, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.scissor(x, y, Math.round(width * progress), height);
    gl.clearColor(1, 0.83, 0.56, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.SCISSOR_TEST);
}

function paint() {
    if (!gl || handedOff) return;
    try { draw(progress); }
    catch (error) { console.warn('[CookingBoot] 首屏绘制失败', error); }
}

function setProgress(value) {
    progress = value;
    paint();
    const stages = { 0: '载入应用模块', 0.2: '创建应用', 0.4: '导入 Cocos 引擎',
        0.6: '引擎已导入，初始化适配器', 1: '移交画布，启动游戏' };
    console.info('[CookingBoot]', stages[value] || value);
    // Give the native canvas a chance to present without waiting for a display callback.
    return new Promise(resolve => setTimeout(resolve, 0));
}

function start(alpha, antialias, useWebgl2) {
    const options = { alpha: alpha === 'true', antialias: antialias !== 'false', depth: true, stencil: true };
    try {
        gl = useWebgl2 === 'true' && window.canvas.getContext('webgl2', options);
        window.WebGL2RenderingContext = !!gl;
        gl = gl || window.canvas.getContext('webgl', options);
        if (!gl) throw new Error('启动画布未返回 WebGL 上下文');
        const image = new Image();
        image.onload = () => {
            if (handedOff) return;
            try { prepareCover(image); paint(); }
            catch (error) { console.warn('[CookingBoot] 首屏纹理加载失败', error); }
        };
        image.onerror = () => console.warn('[CookingBoot] 启动封面读取失败', coverPath);
        image.src = coverPath;
    } catch (error) { console.warn('[CookingBoot] 首屏初始化失败', error); }
    return setProgress(0);
}

async function end() {
    await setProgress(1);
    handedOff = true;
    if (!gl) return;
    try {
        if (photoAspect) gl.disableVertexAttribArray(position);
        gl.useProgram(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D, null);
        if (vertices) gl.deleteBuffer(vertices);
        if (texture) gl.deleteTexture(texture);
        if (program) gl.deleteProgram(program);
    } catch (error) { console.warn('[CookingBoot] 首屏资源释放失败', error); }
}

module.exports = { start, setProgress, end };
