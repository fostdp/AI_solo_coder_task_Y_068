class SoilProfileSimulator {
    constructor() {
        this.canvas = document.getElementById('soilCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.isRunning = false;
        this.animationId = null;
        this.currentClimateId = null;
        
        this.params = {
            rainfall: 800,
            temperature: 15,
            parentRock: 'granite',
            simSpeed: 10
        };
        
        this.rockProperties = {
            granite: { weatheringRate: 0.02, baseColor: [200, 180, 160], nutrientLevel: 0.6 },
            basalt: { weatheringRate: 0.035, baseColor: [100, 90, 80], nutrientLevel: 0.9 },
            limestone: { weatheringRate: 0.025, baseColor: [220, 210, 190], nutrientLevel: 0.7 },
            shale: { weatheringRate: 0.03, baseColor: [140, 120, 100], nutrientLevel: 0.8 },
            sandstone: { weatheringRate: 0.015, baseColor: [180, 160, 130], nutrientLevel: 0.5 }
        };
        
        this.initLayers();
        this.bindEvents();
        this.render();
    }
    
    initLayers() {
        this.years = 0;
        this.layers = {
            O: { thickness: 0, organicMatter: 0, color: [50, 30, 20] },
            A: { thickness: 1, organicMatter: 0.05, leaching: 0, color: [100, 70, 40] },
            B: { thickness: 2, deposition: 0, clayContent: 0.1, color: [140, 100, 60] },
            C: { thickness: 50, weathered: 0.02, color: [...this.rockProperties[this.params.parentRock].baseColor] }
        };
        this.updateCouplingDisplay({ organicEnhancement: 1.0, clayRetention: 1.0 });
    }
    
    bindEvents() {
        document.getElementById('rainfall').addEventListener('input', (e) => {
            this.params.rainfall = parseInt(e.target.value);
            document.getElementById('rainfallValue').textContent = `${this.params.rainfall} mm`;
        });
        
        document.getElementById('temperature').addEventListener('input', (e) => {
            this.params.temperature = parseInt(e.target.value);
            document.getElementById('temperatureValue').textContent = `${this.params.temperature} °C`;
        });
        
        document.getElementById('parentRock').addEventListener('change', (e) => {
            this.params.parentRock = e.target.value;
            const rock = this.rockProperties[this.params.parentRock];
            this.layers = {
                O: { ...this.layers.O },
                A: { ...this.layers.A, leaching: 0, thickness: 1 + this.layers.A.organicMatter * 20 },
                B: { thickness: 2, deposition: 0, clayContent: 0.1, color: [140, 100, 60] },
                C: { thickness: 50, weathered: 0.02, color: [...rock.baseColor] }
            };
            this.updateLayerColors();
            this.currentClimateId = null;
            this.updateStats();
            this.render();
        });
        
        document.getElementById('simSpeed').addEventListener('input', (e) => {
            this.params.simSpeed = parseInt(e.target.value);
            document.getElementById('simSpeedValue').textContent = `${this.params.simSpeed} 年`;
        });
        
        document.getElementById('startBtn').addEventListener('click', () => this.toggleSimulation());
        document.getElementById('resetBtn').addEventListener('click', () => this.reset());
        document.getElementById('saveBtn').addEventListener('click', () => this.saveSnapshot());
    }
    
    toggleSimulation() {
        this.isRunning = !this.isRunning;
        const btn = document.getElementById('startBtn');
        btn.textContent = this.isRunning ? '⏸ 暂停模拟' : '▶ 开始模拟';
        
        if (this.isRunning) {
            this.saveClimateParams();
            this.animate();
        } else if (this.animationId) {
            cancelAnimationFrame(this.animationId);
        }
    }
    
    async saveClimateParams() {
        try {
            const response = await fetch('/api/climate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    rainfall: this.params.rainfall,
                    temperature: this.params.temperature,
                    parent_rock: this.params.parentRock
                })
            });
            const data = await response.json();
            this.currentClimateId = data.id;
        } catch (error) {
            console.error('保存气候参数失败:', error);
        }
    }
    
    validateLayerData() {
        const requiredLayers = ['O', 'A', 'B', 'C'];
        for (const layerName of requiredLayers) {
            const layer = this.layers[layerName];
            if (!layer) {
                console.warn(`Layer ${layerName} is missing`);
                return false;
            }
            if (typeof layer.thickness !== 'number' || layer.thickness < 0) {
                console.warn(`Invalid thickness for layer ${layerName}: ${layer.thickness}`);
                return false;
            }
        }
        return true;
    }

    async saveSnapshot() {
        if (!this.validateLayerData()) {
            alert('数据校验失败，请检查土层数据');
            return;
        }
        
        if (!this.currentClimateId) {
            await this.saveClimateParams();
        }
        
        const rock = this.rockProperties[this.params.parentRock];
        const rainfallFactor = this.params.rainfall / 1000;
        const tempFactor = Math.max(0, Math.min(1, (this.params.temperature + 10) / 40));
        const hasWaterInfiltration = this.params.rainfall > 100;
        
        const delta = this.calculateCoupledDeltas(1, rainfallFactor, tempFactor, rock, hasWaterInfiltration);
        
        const sanitizedLayers = {
            O: { ...this.layers.O, thickness: Math.max(0, this.layers.O.thickness) },
            A: { ...this.layers.A, thickness: Math.max(0, this.layers.A.thickness) },
            B: { ...this.layers.B, thickness: Math.max(0, this.layers.B.thickness) },
            C: { ...this.layers.C, thickness: Math.max(0, this.layers.C.thickness) }
        };
        
        try {
            const response = await fetch('/api/snapshot', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    climate_id: this.currentClimateId,
                    layer_data: sanitizedLayers,
                    years_simulated: this.years,
                    coupling_metadata: {
                        algorithm: 'coupled-parallel-v1',
                        organic_enhancement: delta.coupling.organicEnhancement,
                        clay_retention: delta.coupling.clayRetention,
                        net_organic_flux: delta.coupling.netOrganicFlux,
                        timestamp: new Date().toISOString()
                    }
                })
            });
            
            const result = await response.json();
            
            if (result.status === 'committed') {
                alert(`✅ 快照保存成功！ID: ${result.id}\n版本: ${result.version}`);
            } else {
                alert(`快照保存失败: ${result.error || '未知错误'}`);
            }
        } catch (error) {
            console.error('保存快照失败:', error);
            alert('保存失败，请检查网络连接');
        }
    }
    
    reset() {
        this.isRunning = false;
        document.getElementById('startBtn').textContent = '▶ 开始模拟';
        if (this.animationId) {
            cancelAnimationFrame(this.animationId);
        }
        this.initLayers();
        this.updateStats();
        this.render();
    }
    
    simulateStep(years) {
        const rock = this.rockProperties[this.params.parentRock];
        const rainfallFactor = this.params.rainfall / 1000;
        const tempFactor = Math.max(0, Math.min(1, (this.params.temperature + 10) / 40));
        const hasWaterInfiltration = this.params.rainfall > 100;

        const delta = this.calculateCoupledDeltas(years, rainfallFactor, tempFactor, rock, hasWaterInfiltration);
        this.applyUnifiedUpdate(delta);
        this.updateLayerColors();
        this.updateCouplingDisplay(delta.coupling);
        this.years += years;
    }

    updateCouplingDisplay(coupling) {
        const omDisplay = document.getElementById('organicEnhancement');
        const clayDisplay = document.getElementById('clayRetention');
        if (omDisplay) {
            omDisplay.textContent = (coupling.organicEnhancement * 100).toFixed(1) + '%';
        }
        if (clayDisplay) {
            clayDisplay.textContent = (coupling.clayRetention * 100).toFixed(1) + '%';
        }
    }

    calculateCoupledDeltas(years, rainfallFactor, tempFactor, rock, hasWaterInfiltration) {
        const organicProduction = tempFactor * Math.exp(-Math.pow(this.params.temperature - 20, 2) / 200) * 0.1;
        const organicDecomposition = tempFactor * 0.05;
        const netOrganic = organicProduction - organicDecomposition;
        
        const leachingRate = hasWaterInfiltration ? rainfallFactor * 0.008 : 0;
        const depositionRate = leachingRate * 0.6;
        const weatheringRate = rock.weatheringRate * tempFactor;

        const currentOM = this.layers.O.organicMatter;
        const currentLeaching = this.layers.A.leaching;
        const currentDeposition = this.layers.B.deposition;
        const organicEnhancement = 1 + currentOM * 0.3;
        const clayRetention = 1 + this.layers.B.clayContent * 0.2;

        return {
            O: {
                organicMatter: netOrganic * years * organicEnhancement,
                thickness: null
            },
            A: {
                organicMatter: organicProduction * 0.3 * years * organicEnhancement,
                leaching: leachingRate * years * organicEnhancement,
                thickness: null
            },
            B: {
                deposition: depositionRate * years / clayRetention,
                clayContent: depositionRate * 0.1 * years,
                thickness: null
            },
            C: {
                weathered: weatheringRate * years
            },
            coupling: {
                organicEnhancement,
                clayRetention,
                netOrganicFlux: netOrganic
            }
        };
    }

    applyUnifiedUpdate(delta) {
        this.layers.O.organicMatter = Math.max(0, Math.min(1, 
            this.layers.O.organicMatter + delta.O.organicMatter));
        this.layers.O.thickness = this.layers.O.organicMatter * 15;

        this.layers.A.organicMatter = Math.min(0.5, 
            this.layers.A.organicMatter + delta.A.organicMatter);
        if (this.params.rainfall > 100) {
            this.layers.A.leaching += delta.A.leaching;
        }
        this.layers.A.thickness = 1 + this.layers.A.organicMatter * 20 + 
            (this.params.rainfall > 100 ? this.layers.A.leaching * 5 : 0);

        if (this.params.rainfall > 100) {
            this.layers.B.deposition += delta.B.deposition;
            this.layers.B.clayContent = Math.min(0.5, 
                this.layers.B.clayContent + delta.B.clayContent);
        }
        this.layers.B.thickness = 2 + this.layers.B.deposition * 8;

        this.layers.C.weathered = Math.min(1, 
            this.layers.C.weathered + delta.C.weathered);
    }
    
    updateLayerColors() {
        const organicDarkness = this.layers.O.organicMatter;
        this.layers.O.color = [
            Math.floor(80 - organicDarkness * 50),
            Math.floor(50 - organicDarkness * 30),
            Math.floor(30 - organicDarkness * 15)
        ];
        
        const aOrganic = this.layers.A.organicMatter;
        this.layers.A.color = [
            Math.floor(140 - aOrganic * 60),
            Math.floor(100 - aOrganic * 40),
            Math.floor(60 - aOrganic * 25)
        ];
        
        const bClay = this.layers.B.clayContent;
        this.layers.B.color = [
            Math.floor(160 - bClay * 40),
            Math.floor(120 - bClay * 30),
            Math.floor(70 + bClay * 20)
        ];
        
        const cWeathered = this.layers.C.weathered;
        const baseColor = this.rockProperties[this.params.parentRock].baseColor;
        this.layers.C.color = [
            Math.floor(baseColor[0] - cWeathered * 20),
            Math.floor(baseColor[1] - cWeathered * 15),
            Math.floor(baseColor[2] - cWeathered * 10)
        ];
    }
    
    updateStats() {
        document.getElementById('yearsDisplay').textContent = this.years;
        document.getElementById('oThickness').textContent = this.layers.O.thickness.toFixed(1);
        document.getElementById('aThickness').textContent = this.layers.A.thickness.toFixed(1);
        document.getElementById('bThickness').textContent = this.layers.B.thickness.toFixed(1);
    }
    
    render() {
        const ctx = this.ctx;
        const width = this.canvas.width;
        const height = this.canvas.height;
        
        ctx.clearRect(0, 0, width, height);
        
        const skyGradient = ctx.createLinearGradient(0, 0, 0, 80);
        skyGradient.addColorStop(0, '#87CEEB');
        skyGradient.addColorStop(1, '#E0F4FF');
        ctx.fillStyle = skyGradient;
        ctx.fillRect(0, 0, width, 80);
        
        ctx.fillStyle = '#228B22';
        for (let i = 0; i < width; i += 8) {
            const grassHeight = 10 + Math.sin(i * 0.1 + this.years * 0.01) * 3;
            ctx.fillRect(i, 80 - grassHeight, 3, grassHeight);
        }
        
        let currentY = 80;
        const layerOrder = ['O', 'A', 'B', 'C'];
        const maxTotalThickness = 520;
        
        const validLayers = layerOrder.filter(layerName => {
            const layer = this.layers[layerName];
            return layer && layer.thickness >= 0;
        });
        
        const totalThickness = validLayers.reduce((sum, layerName) => {
            const layer = this.layers[layerName];
            return sum + Math.max(0, layer.thickness);
        }, 0);
        
        const scale = totalThickness > 0 ? Math.min(1, maxTotalThickness / totalThickness) : 1;
        
        const layerRenderInfo = validLayers.map(layerName => {
            const layer = this.layers[layerName];
            const rawThickness = Math.max(0, layer.thickness);
            const displayThickness = rawThickness * scale;
            
            return {
                name: layerName,
                layer,
                rawThickness,
                displayThickness,
                shouldRender: displayThickness >= 0.1
            };
        });
        
        layerRenderInfo.forEach((info) => {
            if (!info.shouldRender) {
                if (info.displayThickness > 0 && info.displayThickness < 0.1) {
                    ctx.strokeStyle = 'rgba(100, 100, 100, 0.3)';
                    ctx.lineWidth = 1;
                    ctx.setLineDash([5, 5]);
                    ctx.beginPath();
                    ctx.moveTo(50, currentY);
                    ctx.lineTo(width - 50, currentY);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    
                    ctx.fillStyle = 'rgba(150, 150, 150, 0.8)';
                    ctx.font = '10px Arial';
                    ctx.textAlign = 'left';
                    ctx.fillText(`${info.name}层(微)`, 55, currentY + 8);
                }
                return;
            }
            
            const gradient = ctx.createLinearGradient(0, currentY, 0, currentY + info.displayThickness);
            const [r, g, b] = info.layer.color;
            gradient.addColorStop(0, `rgb(${r}, ${g}, ${b})`);
            gradient.addColorStop(1, `rgb(${Math.max(0, r - 20)}, ${Math.max(0, g - 15)}, ${Math.max(0, b - 10)})`);
            
            ctx.fillStyle = gradient;
            ctx.fillRect(50, currentY, width - 100, info.displayThickness);
            
            ctx.strokeStyle = 'rgba(0,0,0,0.1)';
            ctx.lineWidth = 1;
            for (let y = currentY + 10; y < currentY + info.displayThickness - 5; y += 15) {
                ctx.beginPath();
                for (let x = 50; x < width - 50; x += 5) {
                    const offset = Math.sin(x * 0.05 + y * 0.02) * 2;
                    if (x === 50) ctx.moveTo(x, y + offset);
                    else ctx.lineTo(x, y + offset);
                }
                ctx.stroke();
            }
            
            if (info.displayThickness > 25) {
                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.font = 'bold 14px Arial';
                ctx.textAlign = 'center';
                ctx.fillText(`${info.name}层`, width / 2, currentY + info.displayThickness / 2 + 5);
                
                ctx.font = '11px Arial';
                ctx.fillStyle = 'rgba(0,0,0,0.7)';
                ctx.fillText(`${info.rawThickness.toFixed(1)} cm`, width / 2, currentY + info.displayThickness / 2 + 22);
            } else if (info.displayThickness > 12) {
                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.font = '11px Arial';
                ctx.textAlign = 'center';
                ctx.fillText(info.name, width / 2, currentY + info.displayThickness / 2 + 4);
            }
            
            ctx.strokeStyle = 'rgba(0,0,0,0.3)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(50, currentY);
            ctx.lineTo(width - 50, currentY);
            ctx.stroke();
            
            currentY += info.displayThickness;
        });
        
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 3;
        ctx.strokeRect(50, 80, width - 100, Math.max(1, currentY - 80));
        
        this.drawScale(currentY);
        
        this.renderZeroLayerIndicator(ctx, width);
    }
    
    renderZeroLayerIndicator(ctx, width) {
        const zeroLayers = [];
        if (this.layers.O.thickness < 0.1) zeroLayers.push('O');
        if (this.layers.A.thickness < 0.1) zeroLayers.push('A');
        if (this.layers.B.thickness < 0.1) zeroLayers.push('B');
        
        if (zeroLayers.length > 0) {
            ctx.fillStyle = 'rgba(255, 193, 7, 0.9)';
            ctx.font = '12px Arial';
            ctx.textAlign = 'right';
            ctx.fillText(`未发育: ${zeroLayers.join('/')}层`, width - 60, 75);
        }
    }
    
    drawScale(currentY) {
        const ctx = this.ctx;
        ctx.fillStyle = '#333';
        ctx.font = '12px Arial';
        ctx.textAlign = 'left';
        
        ctx.fillText('深度', 10, 70);
        
        const totalDepth = Object.values(this.layers).reduce((sum, l) => sum + l.thickness, 0);
        const scaleY = 80 + (currentY - 80) * 0.5;
        
        ctx.strokeStyle = '#333';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(20, 80);
        ctx.lineTo(20, currentY);
        ctx.stroke();
        
        for (let i = 0; i <= 5; i++) {
            const depth = (totalDepth / 5) * i;
            const y = 80 + ((currentY - 80) / 5) * i;
            ctx.beginPath();
            ctx.moveTo(15, y);
            ctx.lineTo(25, y);
            ctx.stroke();
            ctx.fillText(`${depth.toFixed(0)}cm`, 5, y + 4);
        }
    }
    
    animate() {
        if (!this.isRunning) return;
        
        this.simulateStep(this.params.simSpeed);
        this.updateStats();
        this.render();
        
        this.animationId = requestAnimationFrame(() => this.animate());
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new SoilProfileSimulator();
});
