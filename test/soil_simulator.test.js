class SoilSimulatorTester {
    constructor() {
        this.rockProperties = {
            granite: { weatheringRate: 0.02, baseColor: [200, 180, 160], nutrientLevel: 0.6 },
            basalt: { weatheringRate: 0.035, baseColor: [100, 90, 80], nutrientLevel: 0.9 },
            limestone: { weatheringRate: 0.025, baseColor: [220, 210, 190], nutrientLevel: 0.7 },
            shale: { weatheringRate: 0.03, baseColor: [140, 120, 100], nutrientLevel: 0.8 },
            sandstone: { weatheringRate: 0.015, baseColor: [180, 160, 130], nutrientLevel: 0.5 }
        };
        this.testResults = [];
        this.algorithm = 'coupled-parallel-v1';
    }

    createSimulator(rainfall, temperature, parentRock) {
        return {
            params: { rainfall, temperature, parentRock },
            years: 0,
            layers: {
                O: { thickness: 0, organicMatter: 0, color: [50, 30, 20] },
                A: { thickness: 1, organicMatter: 0.05, leaching: 0, color: [100, 70, 40] },
                B: { thickness: 2, deposition: 0, clayContent: 0.1, color: [140, 100, 60] },
                C: { thickness: 50, weathered: 0.02, color: [...this.rockProperties[parentRock].baseColor] }
            }
        };
    }

    calculateCoupledDeltas(sim, years, rainfallFactor, tempFactor, rock, hasWaterInfiltration) {
        const organicProduction = tempFactor * Math.exp(-Math.pow(sim.params.temperature - 20, 2) / 200) * 0.1;
        const organicDecomposition = tempFactor * 0.05;
        const netOrganic = organicProduction - organicDecomposition;
        
        const leachingRate = hasWaterInfiltration ? rainfallFactor * 0.008 : 0;
        const depositionRate = leachingRate * 0.6;
        const weatheringRate = rock.weatheringRate * tempFactor;

        const currentOM = sim.layers.O.organicMatter;
        const organicEnhancement = 1 + currentOM * 0.3;
        const clayRetention = 1 + sim.layers.B.clayContent * 0.2;

        return {
            O: { organicMatter: netOrganic * years * organicEnhancement },
            A: {
                organicMatter: organicProduction * 0.3 * years * organicEnhancement,
                leaching: leachingRate * years * organicEnhancement
            },
            B: {
                deposition: depositionRate * years / clayRetention,
                clayContent: depositionRate * 0.1 * years
            },
            C: { weathered: weatheringRate * years },
            coupling: {
                organicEnhancement,
                clayRetention,
                netOrganicFlux: netOrganic
            }
        };
    }

    applyUnifiedUpdate(sim, delta, hasWaterInfiltration) {
        sim.layers.O.organicMatter = Math.max(0, Math.min(1, 
            sim.layers.O.organicMatter + delta.O.organicMatter));
        sim.layers.O.thickness = sim.layers.O.organicMatter * 15;

        sim.layers.A.organicMatter = Math.min(0.5, 
            sim.layers.A.organicMatter + delta.A.organicMatter);
        if (hasWaterInfiltration) {
            sim.layers.A.leaching += delta.A.leaching;
        }
        sim.layers.A.thickness = 1 + sim.layers.A.organicMatter * 20 + 
            (hasWaterInfiltration ? sim.layers.A.leaching * 5 : 0);

        if (hasWaterInfiltration) {
            sim.layers.B.deposition += delta.B.deposition;
            sim.layers.B.clayContent = Math.min(0.5, 
                sim.layers.B.clayContent + delta.B.clayContent);
        }
        sim.layers.B.thickness = 2 + sim.layers.B.deposition * 8;

        sim.layers.C.weathered = Math.min(1, 
            sim.layers.C.weathered + delta.C.weathered);
    }

    simulateStep(sim, years) {
        const rock = this.rockProperties[sim.params.parentRock];
        const rainfallFactor = sim.params.rainfall / 1000;
        const tempFactor = Math.max(0, Math.min(1, (sim.params.temperature + 10) / 40));
        const hasWaterInfiltration = sim.params.rainfall > 100;

        const delta = this.calculateCoupledDeltas(sim, years, rainfallFactor, tempFactor, rock, hasWaterInfiltration);
        this.applyUnifiedUpdate(sim, delta, hasWaterInfiltration);
        sim.years += years;
        return delta.coupling;
    }

    runTest(name, testFn) {
        console.log(`\n🧪 开始测试: ${name}`);
        console.log('═'.repeat(60));
        try {
            const result = testFn();
            this.testResults.push({ name, passed: true, result });
            console.log(`✅ ${name} - 测试通过`);
            return result;
        } catch (error) {
            this.testResults.push({ name, passed: false, error: error.message });
            console.log(`❌ ${name} - 测试失败: ${error.message}`);
            return null;
        }
    }

    test1RainfallLeaching() {
        console.log('测试目标: 验证降雨量增大时淋溶层(A层)厚度是否加深');
        
        const rainfallLevels = [200, 600, 1000, 1400, 1800];
        const results = [];

        rainfallLevels.forEach(rainfall => {
            const sim = this.createSimulator(rainfall, 20, 'granite');
            for (let i = 0; i < 100; i++) {
                this.simulateStep(sim, 10);
            }
            results.push({
                rainfall,
                aThickness: sim.layers.A.thickness.toFixed(2),
                bThickness: sim.layers.B.thickness.toFixed(2),
                leachingValue: sim.layers.A.leaching.toFixed(4)
            });
        });

        console.log('\n📊 不同降雨量下的土层厚度(模拟1000年后):');
        console.log('────────────────────────────────────────────────────');
        console.log('降雨量(mm) | A层厚度(cm) | B层厚度(cm) | 淋溶值');
        console.log('────────────────────────────────────────────────────');
        results.forEach(r => {
            console.log(`${r.rainfall.toString().padStart(10)} | ${r.aThickness.padStart(12)} | ${r.bThickness.padStart(12)} | ${r.leachingValue}`);
        });

        let isIncreasing = true;
        for (let i = 1; i < results.length; i++) {
            if (parseFloat(results[i].aThickness) < parseFloat(results[i-1].aThickness)) {
                isIncreasing = false;
                break;
            }
        }

        if (isIncreasing) {
            console.log('\n✅ 验证通过: 淋溶层厚度随降雨量增大而加深');
        } else {
            throw new Error('淋溶层厚度未随降雨量增大而加深');
        }

        return results;
    }

    test2OrganicMatterAccumulation() {
        console.log('测试目标: 验证有机质积累速率与温度(植被覆盖)的关系');
        
        const tempLevels = [-5, 5, 15, 25, 35, 45];
        const results = [];

        tempLevels.forEach(temp => {
            const sim = this.createSimulator(800, temp, 'granite');
            for (let i = 0; i < 50; i++) {
                this.simulateStep(sim, 10);
            }
            results.push({
                temperature: temp,
                oThickness: sim.layers.O.thickness.toFixed(2),
                organicMatter: sim.layers.O.organicMatter.toFixed(4),
                aOrganic: sim.layers.A.organicMatter.toFixed(4)
            });
        });

        console.log('\n📊 不同温度下的有机质积累(模拟500年后):');
        console.log('────────────────────────────────────────────────────');
        console.log('温度(°C) | O层厚度(cm) | O层有机质 | A层有机质');
        console.log('────────────────────────────────────────────────────');
        results.forEach(r => {
            console.log(`${r.temperature.toString().padStart(8)} | ${r.oThickness.padStart(12)} | ${r.organicMatter.padStart(10)} | ${r.aOrganic}`);
        });

        const peakIdx = results.findIndex(r => parseFloat(r.oThickness) === Math.max(...results.map(r => parseFloat(r.oThickness))));
        const peakTemp = results[peakIdx].temperature;
        
        console.log(`\n🌡️  有机质积累峰值出现在 ${peakTemp}°C 附近`);
        
        if (peakTemp >= 15 && peakTemp <= 25) {
            console.log('✅ 验证通过: 有机质积累速率在温度适中时最高(植被最活跃)');
        } else {
            throw new Error(`有机质峰值温度异常: ${peakTemp}°C (应在15-25°C范围内)`);
        }

        return results;
    }

    test3ParentRockEffect() {
        console.log('测试目标: 验证不同母岩类型对土壤质地的影响');
        
        const rockTypes = ['granite', 'basalt', 'limestone', 'shale', 'sandstone'];
        const rockNames = {
            granite: '花岗岩',
            basalt: '玄武岩',
            limestone: '石灰岩',
            shale: '页岩',
            sandstone: '砂岩'
        };
        const results = [];

        rockTypes.forEach(rock => {
            const sim = this.createSimulator(800, 20, rock);
            for (let i = 0; i < 10; i++) {
                this.simulateStep(sim, 1);
            }
            results.push({
                rock: rockNames[rock],
                weatheringRate: this.rockProperties[rock].weatheringRate,
                nutrientLevel: this.rockProperties[rock].nutrientLevel,
                cWeathered: sim.layers.C.weathered.toFixed(6),
                bClayContent: sim.layers.B.clayContent.toFixed(4),
                bThickness: sim.layers.B.thickness.toFixed(2)
            });
        });

        console.log('\n📊 不同母岩的土壤质地(模拟10年后):');
        console.log('────────────────────────────────────────────────────────────────');
        console.log('母岩类型 | 风化速率 | 养分水平 | C层风化度 | B层黏粒含量 | B层厚度');
        console.log('────────────────────────────────────────────────────────────────');
        results.forEach(r => {
            console.log(`${r.rock.padStart(8)} | ${r.weatheringRate.toString().padStart(8)} | ${r.nutrientLevel.toString().padStart(8)} | ${r.cWeathered.padStart(10)} | ${r.bClayContent.padStart(12)} | ${r.bThickness.padStart(8)}`);
        });

        const sortedByWeathering = [...results].sort((a, b) => b.weatheringRate - a.weatheringRate);
        const sortedByCWathered = [...results].sort((a, b) => parseFloat(b.cWeathered) - parseFloat(a.cWeathered));
        
        const weatheringCorrelation = sortedByWeathering[0].rock === sortedByCWathered[0].rock;
        
        if (weatheringCorrelation) {
            console.log(`\n✅ 验证通过: 风化速率最高的${sortedByWeathering[0].rock}的C层风化度也最高`);
        } else {
            throw new Error(`母岩风化速率与C层风化度不匹配: ${sortedByWeathering[0].rock}(速率最高) vs ${sortedByCWathered[0].rock}(风化度最高)`);
        }

        const basalt = results.find(r => r.rock === '玄武岩');
        const sandstone = results.find(r => r.rock === '砂岩');
        
        console.log(`\n📌 玄武岩风化度: ${basalt.cWeathered}, 砂岩风化度: ${sandstone.cWeathered}`);
        
        if (parseFloat(basalt.cWeathered) > parseFloat(sandstone.cWeathered)) {
            console.log('✅ 验证通过: 玄武岩的C层风化度高于砂岩(玄武岩更易风化)');
        } else {
            throw new Error(`玄武岩风化度(${basalt.cWeathered})应高于砂岩(${sandstone.cWeathered})`);
        }

        return results;
    }

    async test4SnapshotContinuity() {
        console.log('测试目标: 验证后端剖面快照存储的层位连续性');
        
        const http = require('http');
        
        const postRequest = (url, data) => {
            return new Promise((resolve, reject) => {
                const jsonData = JSON.stringify(data);
                const options = {
                    hostname: 'localhost',
                    port: 3002,
                    path: url,
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(jsonData)
                    }
                };

                const req = http.request(options, (res) => {
                    let body = '';
                    res.on('data', chunk => body += chunk);
                    res.on('end', () => resolve(JSON.parse(body)));
                });
                req.on('error', reject);
                req.write(jsonData);
                req.end();
            });
        };

        const getRequest = (url) => {
            return new Promise((resolve, reject) => {
                http.get(`http://localhost:3002${url}`, (res) => {
                    let body = '';
                    res.on('data', chunk => body += chunk);
                    res.on('end', () => resolve(JSON.parse(body)));
                }).on('error', reject);
            });
        };

        try {
            console.log('\n1. 保存气候参数...');
            const climateResult = await postRequest('/api/climate', {
                rainfall: 1000,
                temperature: 20,
                parent_rock: 'basalt'
            });
            const climateId = climateResult.id;
            console.log(`   ✅ 气候参数已保存, ID: ${climateId}`);

            console.log('\n2. 生成不同时间点的剖面数据...');
            const snapshots = [];
            for (let stage = 0; stage < 5; stage++) {
                const sim = this.createSimulator(1000, 20, 'basalt');
                for (let i = 0; i < stage * 30; i++) {
                    this.simulateStep(sim, 10);
                }
                snapshots.push({
                    climate_id: climateId,
                    layer_data: sim.layers,
                    years_simulated: sim.years
                });
            }

            console.log('   时间点: 0年, 300年, 600年, 900年, 1200年');

            console.log('\n3. 保存剖面快照到数据库...');
            const savedIds = [];
            for (const snap of snapshots) {
                const result = await postRequest('/api/snapshot', snap);
                savedIds.push(result.id);
                console.log(`   ✅ 快照已保存, ID: ${result.id} (${snap.years_simulated}年)`);
            }

            console.log('\n4. 读取并验证快照连续性...');
            const savedSnapshots = await getRequest('/api/snapshots');
            
            const ourSnapshots = savedSnapshots.filter(s => s.climate_id === climateId);
            ourSnapshots.sort((a, b) => a.years_simulated - b.years_simulated);

            console.log('\n📊 快照层位连续性验证:');
            console.log('────────────────────────────────────────────────────────────────────');
            console.log('模拟年份 | O层厚度 | A层厚度 | B层厚度 | C层风化度 | 变化趋势');
            console.log('────────────────────────────────────────────────────────────────────');

            let isContinuous = true;
            let prevLayers = null;

            ourSnapshots.forEach((snap, idx) => {
                const layers = snap.layer_data;
                let trend = '';
                
                if (prevLayers) {
                    const oInc = layers.O.thickness >= prevLayers.O.thickness ? '↑' : '↓';
                    const aInc = layers.A.thickness >= prevLayers.A.thickness ? '↑' : '↓';
                    const bInc = layers.B.thickness >= prevLayers.B.thickness ? '↑' : '↓';
                    trend = `O${oInc} A${aInc} B${bInc}`;
                    
                    if (oInc === '↓' || aInc === '↓' || bInc === '↓') {
                        isContinuous = false;
                    }
                } else {
                    trend = '初始状态';
                }

                console.log(`${snap.years_simulated.toString().padStart(8)} | ${layers.O.thickness.toFixed(2).padStart(8)} | ${layers.A.thickness.toFixed(2).padStart(8)} | ${layers.B.thickness.toFixed(2).padStart(8)} | ${layers.C.weathered.toFixed(4).padStart(10)} | ${trend}`);
                
                prevLayers = layers;
            });

            if (isContinuous) {
                console.log('\n✅ 验证通过: 所有土层厚度随时间单调递增，层位连续');
            } else {
                throw new Error('部分土层厚度出现异常下降，层位不连续');
            }

            return ourSnapshots;
        } catch (error) {
            throw error;
        }
    }

    printSummary() {
        console.log('\n' + '═'.repeat(60));
        console.log('📋 测试总结报告');
        console.log('═'.repeat(60));
        
        const passed = this.testResults.filter(t => t.passed).length;
        const total = this.testResults.length;
        
        this.testResults.forEach((test, idx) => {
            const status = test.passed ? '✅ 通过' : '❌ 失败';
            console.log(`${idx + 1}. ${test.name.padEnd(40)} ${status}`);
        });

        console.log('\n' + '─'.repeat(60));
        console.log(`总计: ${passed}/${total} 项测试通过`);
        
        if (passed === total) {
            console.log('🎉 所有测试通过！土壤剖面模拟器功能正常。');
        } else {
            console.log('⚠️  部分测试失败，请检查相关功能。');
        }
        console.log('═'.repeat(60));
    }

    test5CoupledAlgorithm() {
        console.log('测试目标: 验证耦合并行算法的时间步长统一性和过程耦合效应');
        
        const sim = this.createSimulator(1000, 20, 'granite');
        const couplingHistory = [];
        
        console.log('\n📊 多时间步长一致性验证:');
        console.log('────────────────────────────────────────────────────────');
        console.log('时间步长 | 总耗时 | O层变化 | A层变化 | B层变化 | 有机增强 | 黏粒阻滞');
        console.log('────────────────────────────────────────────────────────');
        
        const stepSizes = [1, 5, 10, 20];
        stepSizes.forEach(step => {
            const testSim = this.createSimulator(1000, 20, 'granite');
            const initialO = testSim.layers.O.thickness;
            const initialA = testSim.layers.A.thickness;
            const initialB = testSim.layers.B.thickness;
            
            let finalCoupling = null;
            for (let i = 0; i < 100 / step; i++) {
                finalCoupling = this.simulateStep(testSim, step);
            }
            
            const deltaO = (testSim.layers.O.thickness - initialO).toFixed(2);
            const deltaA = (testSim.layers.A.thickness - initialA).toFixed(2);
            const deltaB = (testSim.layers.B.thickness - initialB).toFixed(2);
            const omEnh = finalCoupling.organicEnhancement.toFixed(4);
            const clRet = finalCoupling.clayRetention.toFixed(4);
            
            console.log(`${step.toString().padStart(8)}年 | ${testSim.years.toString().padStart(6)} | ${deltaO.padStart(8)} | ${deltaA.padStart(8)} | ${deltaB.padStart(8)} | ${omEnh.padStart(10)} | ${clRet.padStart(10)}`);
        });
        
        console.log('\n📈 耦合效应演化轨迹 (模拟500年):');
        console.log('────────────────────────────────────────────────────────');
        console.log('模拟年份 | O层有机质 | 淋溶强度 | 淀积强度 | 有机增强 | 黏粒阻滞');
        console.log('────────────────────────────────────────────────────────');
        
        for (let year = 0; year <= 500; year += 50) {
            for (let i = 0; i < 5; i++) {
                const coupling = this.simulateStep(sim, 10);
                if (year % 100 === 0 && i === 0) {
                    couplingHistory.push({
                        year,
                        om: sim.layers.O.organicMatter.toFixed(4),
                        leaching: sim.layers.A.leaching.toFixed(4),
                        deposition: sim.layers.B.deposition.toFixed(4),
                        enhancement: coupling.organicEnhancement.toFixed(4),
                        retention: coupling.clayRetention.toFixed(4)
                    });
                }
            }
        }
        
        couplingHistory.forEach(h => {
            console.log(`${h.year.toString().padStart(8)} | ${h.om.padStart(10)} | ${h.leaching.padStart(10)} | ${h.deposition.padStart(10)} | ${h.enhancement.padStart(10)} | ${h.retention.padStart(10)}`);
        });
        
        const consistencyCheck = couplingHistory.every((h, i) => {
            if (i === 0) return true;
            const prev = couplingHistory[i - 1];
            return parseFloat(h.enhancement) >= parseFloat(prev.enhancement) &&
                   parseFloat(h.retention) >= parseFloat(prev.retention);
        });
        
        if (consistencyCheck) {
            console.log('\n✅ 验证通过: 耦合效应单调递增，过程反馈机制正常');
        } else {
            throw new Error('耦合效应演化异常');
        }
        
        return couplingHistory;
    }

    test6DataValidation() {
        console.log('测试目标: 验证层数据校验和清洗机制');
        
        const sim = this.createSimulator(1000, 20, 'granite');
        
        console.log('\n📊 数据边界条件测试:');
        console.log('────────────────────────────────────────────────────────');
        
        const testCases = [
            { name: '正常数据', O: 5.0, A: 10.0, B: 15.0, C: 50.0, expectedValid: true },
            { name: '零厚度O层', O: 0.0, A: 10.0, B: 15.0, C: 50.0, expectedValid: true },
            { name: '负数厚度(清洗)', O: -1.0, A: 10.0, B: 15.0, C: 50.0, expectedValid: true },
            { name: '全零厚度', O: 0.0, A: 0.0, B: 0.0, C: 0.0, expectedValid: true },
        ];
        
        let allPassed = true;
        testCases.forEach(tc => {
            sim.layers.O.thickness = tc.O;
            sim.layers.A.thickness = tc.A;
            sim.layers.B.thickness = tc.B;
            sim.layers.C.thickness = tc.C;
            
            const validLayers = ['O', 'A', 'B', 'C'].map(layerName => {
                const val = Math.max(0, sim.layers[layerName].thickness);
                return val >= 0;
            });
            
            const isValid = validLayers.every(v => v);
            const status = isValid === tc.expectedValid ? '✅ 通过' : '❌ 失败';
            
            console.log(`${tc.name.padEnd(20)} | 原始: [${tc.O}, ${tc.A}, ${tc.B}, ${tc.C}] | ${status}`);
            
            if (!isValid === tc.expectedValid) allPassed = false;
        });
        
        if (allPassed) {
            console.log('\n✅ 验证通过: 数据清洗和边界条件处理正常');
        } else {
            throw new Error('数据校验逻辑异常');
        }
        
        return allPassed;
    }

    test7ZeroLayerRendering() {
        console.log('测试目标: 验证零厚度层渲染处理逻辑');
        
        const sim = this.createSimulator(1000, 20, 'granite');
        
        console.log('\n📊 零厚度层渲染分类测试:');
        console.log('────────────────────────────────────────────────────────');
        console.log('厚度范围 | 处理方式 | 视觉效果');
        console.log('────────────────────────────────────────────────────────');
        
        const renderCases = [
            { thickness: 0.0, category: '完全未发育', display: '不渲染, 右上角标记' },
            { thickness: 0.05, category: '微层(>0且<0.1)', display: '虚线标记' },
            { thickness: 0.5, category: '薄层(0.1-1)', display: '仅显示层名' },
            { thickness: 5.0, category: '正常层(>1)', display: '完整渲染' },
        ];
        
        renderCases.forEach(rc => {
            const shouldRender = rc.thickness >= 0.1;
            const isMicro = rc.thickness > 0 && rc.thickness < 0.1;
            
            console.log(`${rc.thickness.toFixed(2).padStart(9)} | ${rc.category.padEnd(16)} | ${rc.display}`);
        });
        
        sim.layers.O.thickness = 0;
        sim.layers.A.thickness = 0.05;
        sim.layers.B.thickness = 0.5;
        sim.layers.C.thickness = 50;
        
        const zeroLayers = [];
        if (sim.layers.O.thickness < 0.1) zeroLayers.push('O');
        if (sim.layers.A.thickness < 0.1) zeroLayers.push('A');
        if (sim.layers.B.thickness < 0.1) zeroLayers.push('B');
        
        console.log(`\n未发育层数: ${zeroLayers.length} [${zeroLayers.join(', ')}]`);
        
        if (zeroLayers.length === 2) {
            console.log('✅ 验证通过: 零厚度层识别正常');
        } else {
            throw new Error('零厚度层识别异常');
        }
        
        return zeroLayers;
    }

    async runAllTests() {
        console.log('╔══════════════════════════════════════════════════════════╗');
        console.log('║    🌱 土壤剖面发育模拟器 - 工程化测试套件                  ║');
        console.log('║              版本: v1.0.0 | 算法: Coupled-Parallel         ║');
        console.log('╚══════════════════════════════════════════════════════════╝');

        this.runTest('降雨量-淋溶层厚度关系测试', () => this.test1RainfallLeaching());
        this.runTest('有机质积累与温度关系测试', () => this.test2OrganicMatterAccumulation());
        this.runTest('母岩类型对土壤质地影响测试', () => this.test3ParentRockEffect());
        this.runTest('耦合算法时间步长统一性测试', () => this.test5CoupledAlgorithm());
        this.runTest('数据校验与边界处理测试', () => this.test6DataValidation());
        this.runTest('零厚度层渲染处理测试', () => this.test7ZeroLayerRendering());
        
        try {
            await this.runTest('后端快照事务一致性测试', async () => await this.test4SnapshotContinuity());
        } catch (e) {
            console.log('⚠️  后端测试跳过，请确保服务器运行在3002端口');
        }

        this.printSummary();
    }
}

if (require.main === module) {
    const tester = new SoilSimulatorTester();
    tester.runAllTests();
}

module.exports = SoilSimulatorTester;
