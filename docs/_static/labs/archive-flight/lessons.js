// Module 5, Project 3. Each stage contains complete Python statements.
const field = (id, answer, hint, accepted = []) => ({ id, answer, hint, accepted });
const quoted = (id, value, hint, extra = []) =>
  field(id, '"' + value + '"', hint, ["'" + value + "'", ...extra]);
const numeric = (id, answer, min, max, hint, integer = false) =>
  ({ id, answer: String(answer), hint, numeric: [min, max], integer });
const stages = (...labels) => labels.map(label => ({ label }));
const fixture = (label, name, contents) => ({ label, files: { [name]: contents } });
const card = (label, ...values) => fixture(label, 'mission-card.txt', values.join(','));
const jsonFile = (label, name, value) => fixture(label, name, JSON.stringify(value, null, 2));

export const lessons = [
  {
    id: 'seal-mission',
    title: '封存飞行档案，再飞向归档航点',
    shortTitle: 'Pickle 文件归档',
    topic: '5.3.1 · pickle.dump / pickle.load',
    description: '把任务编号、巡检区域、告警和飞行数据写入归档。首次归档成功时调整高度，恢复原数据后再飞向记录中的坐标。',
    challenge: '切换两张任务卡，对比同一份程序如何升高或下降，以及如何改变平面目的地。观察任务卡和生成的文件分别是什么格式。',
    concept: 'Pickle 文件保存的是二进制字节。这里读回自己生成的归档，用相等比较核对恢复结果。',
    scenarios: [
      card('北桥高空巡检', '北桥', 32, 22, 13, '侧风'),
      card('南堤低空巡视', '南堤', 5, -23, -10, '近地障碍'),
    ],
    stages: stages('写入任务归档', '读回并核对航点'),
    code: String.raw`import pickle

with open("mission-card.txt", encoding="utf-8") as f:
    area, height, x, y, alarm = f.read().split(",")
mission = {"mission_id": "ARC-" + area, "area": area,
           "height": int(height), "x": int(x), "y": int(y),
           "alarms": [alarm]}
with open("mission.pkl", "wb") as archive:
    pickle.{{pickle_save}}(mission, archive)

commands = []
with open("mission.pkl", "rb") as archive:
    archive_size = len(archive.read())
if archive_size:
    commands.append({"action": "altitude", "height": mission["height"],
                     "speed": 12})
print("归档大小（字节）：", archive_size)
# @stage
with open("mission.pkl", {{restore_mode}}) as archive:
    restored = pickle.{{pickle_restore}}(archive)
same_mission = restored {{same_object}} mission
if same_mission:
    commands.append({"action": "move", "x": restored["x"],
                     "y": restored["y"], "speed": 14})
print("恢复内容与原任务一致：", same_mission)`,
    watch: ['mission', 'archive_size', 'restored', 'same_mission'],
    blanks: [
      field('pickle_save', 'dump', '填写 Pickle 的函数名，把 Python 对象直接保存到已经打开的文件。'),
      quoted('restore_mode', 'rb', '读取二进制归档。填写带引号的打开模式。', ['"br"', "'br'"]),
      field('pickle_restore', 'load', '填写 Pickle 的函数名，从打开的二进制文件恢复 Python 对象。'),
      field('same_object', '==', '比较两个字典的内容是否相等，使用比较运算符。'),
    ],
  },
  {
    id: 'resume-profile',
    title: '恢复中断航线，重飞高度曲线',
    shortTitle: '恢复高度曲线',
    topic: '5.3.1 · 二进制读写模式与字典恢复',
    description: '把待恢复的高度采样保存到文件。从归档读回后，先到检查高度，再选取第一条或第二条样本进行升降复测。',
    challenge: '分别选择索引 0 和 1。比较补飞时起初是上升还是下降。检查恢复出来的高度序列和原采样是否一致。',
    concept: '同一个归档文件先写再读。保存列表时，采样次序也会随对象保存下来。',
    scenarios: [
      card('峡湾巡检', '峡湾', 34, 5, 16),
      card('林场巡检', '林场', 6, 27, 12),
    ],
    stages: stages('恢复采样，飞到检查高度', '按下标补飞并收束'),
    code: String.raw`import pickle

with open("mission-card.txt", encoding="utf-8") as f:
    area, *samples = f.read().split(",")
mission = {"area": area, "alt_samples": list(map(int, samples))}
with open("profile.pkl", {{profile_output_mode}}) as archive:
    pickle.dump(mission, archive)
with open("profile.pkl", "rb") as archive:
    restored = pickle.{{read_profile}}(archive)
altitudes = restored["alt_samples"]
commands = [{"action": "altitude", "height": altitudes[-1],
             "speed": 12}]
# @stage
index = {{sample_index}}
chosen_height = altitudes[index]
commands.append({"action": "altitude", "height": chosen_height,
                 "speed": 12})
commands.append({"action": "altitude", "height": altitudes[-1],
                 "speed": 12})
print("任务区域：", restored["area"], "补飞高度：", chosen_height)`,
    watch: ['altitudes', 'restored', 'index', 'chosen_height'],
    blanks: [
      quoted('profile_output_mode', 'wb', '创建或覆盖二进制归档。填写带引号的模式。', ['"bw"', "'bw'"]),
      field('read_profile', 'load', '从已经打开的文件取得归档对象。'),
      numeric('sample_index', 1, 0, 1, '选择第 1 条或第 2 条记录，填写下标 0 或 1。', true),
    ],
  },
  {
    id: 'pickle-packet',
    title: '轮转内存字节包，恢复后飞 8 字',
    shortTitle: 'Pickle 内存字节包',
    topic: '5.3.1 · pickle.dumps / pickle.loads',
    description: '飞行任务只在内存里变成字节包。确认得到 bytes 后试旋，读回字节包才知道怎样飞 8 字。',
    challenge: '让两份任务卡各执行一次，看看返回对象中的圈数和飞行弧线有什么关系。',
    concept: '带 s 的这对 Pickle 函数处理内存中的 bytes。不需要为它们打开目录中的文件。',
    scenarios: [
      card('渔港：左旋后飞半个 8 字', '渔港', 'left', 0.5, 10),
      card('海堤：右旋后飞完整 8 字', '海堤', 'right', 1, 14),
    ],
    stages: stages('转成 bytes 并原地试旋', '还原任务并飞 8 字'),
    code: String.raw`import pickle

with open("mission-card.txt", encoding="utf-8") as f:
    area, direction, loops, scale = f.read().split(",")
mission = {"area": area, "direction": direction,
           "loops": float(loops), "scale": int(scale)}
packet = pickle.{{packet_encode}}(mission)
packet_type = type(packet).__name__
packet_size = len(packet)
commands = []
if isinstance(packet, {{packet_kind}}):
    commands.append({"action": "spin", "turns": 0.75,
                     "direction": mission["direction"], "speed": 150})
print("数据类型：", packet_type, "大小（字节）：", packet_size)
# @stage
recovered = pickle.{{packet_decode}}(packet)
if recovered == mission:
    commands.append({"action": "figure8", "loops": recovered["loops"],
                     "scale": recovered["scale"], "speed": 15})
print("字节包恢复一致：", recovered == mission)`,
    watch: ['mission', 'packet_type', 'packet_size', 'packet', 'recovered'],
    blanks: [
      field('packet_encode', 'dumps', '把对象序列化成内存中的字节包，调用时只传入任务对象。'),
      field('packet_kind', 'bytes', '字节流在 Python 中的类型名，可以作为 isinstance 的第二个参数。'),
      field('packet_decode', 'loads', '仅接收内存中的字节包，返回原数据对象。'),
    ],
  },
  {
    id: 'json-file',
    title: '写出中文飞行简报，环绕区域复核',
    shortTitle: 'JSON 中文简报',
    topic: '5.3.2 · json.dump、ensure_ascii 与 indent',
    description: '先生成一份 JSON 文本，到达简报中的坐标。然后为简报设置中文显示和缩进，观察文件可读性与复核动作的变化。',
    challenge: '切换中文转义开关，试两种缩进宽度。观察文字与文件大小的变化，预测哪种设置会触发绕检。',
    concept: 'ensure_ascii 决定中文是否写成 Unicode 转义。indent 决定多行缩进。两种中文写法都能读回同一个数据对象。',
    scenarios: [
      card('港湾巡检简报', '港湾', -16, 11, '侧风提醒'),
      card('山谷测绘简报', '山谷', 20, -12, '信号较弱'),
    ],
    stages: stages('写出 JSON 并飞往简报坐标', '调整中文和缩进，复核简报'),
    code: String.raw`import json

with open("mission-card.txt", encoding="utf-8") as f:
    area, x, y, alarm = f.read().split(",")
report = {"area": area, "alarms": [alarm], "point": [int(x), int(y)]}
with open("report.json", "w", encoding="utf-8") as f:
    json.{{compact_report}}(report, f)

with open("report.json", encoding="utf-8") as f:
    text = f.read()
commands = []
if text.startswith("{"):
    x, y = report["point"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 13})
print("首版简报字符数：", len(text))
# @stage
with open("report.json", {{report_mode}}, encoding={{report_encoding}}) as f:
    json.dump(report, f, ensure_ascii={{escape_chinese}}, indent={{indent_width}})
with open("report.json", encoding="utf-8") as f:
    formatted = f.read()
chinese_visible = report["area"] in formatted
if chinese_visible:
    commands.append({"action": "orbit", "radius": 8, "laps": 0.5,
                     "direction": "left", "speed": 13})
else:
    commands.append({"action": "spin", "turns": 0.5,
                     "direction": "right", "speed": 160})
print("中文直接可读：", chinese_visible, "行数：", len(formatted.splitlines()))`,
    watch: ['report', 'text', 'formatted', 'chinese_visible'],
    blanks: [
      field('compact_report', 'dump', '填写 JSON 的函数名，直接把 Python 对象保存到已经打开的文本文件。'),
      quoted('report_mode', 'w', '用新版简报覆盖原有文本文件。'),
      quoted('report_encoding', 'utf-8', '使用支持中文的通用 Unicode 编码，和读回时的编码保持一致。', ['"UTF-8"', "'UTF-8'"]),
      field('escape_chinese', 'False', '填布尔值。可以分别尝试开启和关闭 ASCII 限制。', ['True']),
      numeric('indent_width', 2, 1, 4, '填写每层缩进的空格数，允许 1 至 4。', true),
    ],
  },
  {
    id: 'json-route',
    title: '接收外部航线，按顺序巡航',
    shortTitle: '读 JSON 航点文件',
    topic: '5.3.2 · json.load、字典取值与数组',
    description: '打开控制站给的 JSON 文件。恢复后读出任务区的第一站坐标，然后沿剩余点依序飞完。',
    challenge: '切换三角线和折返线，用俯视图数一数航点。比较 JSON 数组读回后在 Python 中的类型。',
    concept: '用文件对象读取整份 JSON 后，JSON object 会成为字典，JSON array 会成为列表。可以直接取值和切片。',
    scenarios: [
      jsonFile('码头三角线', 'waypoints.json', { area: '码头', points: [[-22, 12], [3, 28], [22, 9]], speed: 16 }),
      jsonFile('矿区折返线', 'waypoints.json', { area: '矿区', points: [[19, -10], [8, -25], [-8, -11], [-25, -26]], speed: 13 }),
    ],
    stages: stages('解析航点文件，前往第一站', '取剩余航点，依序巡航'),
    code: String.raw`import json

with open("waypoints.json", "r", encoding="utf-8") as f:
    dispatch = json.{{read_dispatch}}(f)
points = dispatch[{{point_key}}]
x, y = points[0]
commands = [{"action": "move", "x": x, "y": y,
             "speed": dispatch["speed"]}]
print("数据类型：", type(dispatch).__name__, type(points).__name__)
# @stage
rest = points[{{start_index}}:]
commands.append({"action": "route", "points": rest,
                 "speed": dispatch["speed"]})
print("后续航点：", rest)`,
    watch: ['dispatch', 'points', 'x', 'y', 'rest'],
    blanks: [
      field('read_dispatch', 'load', '给的是打开后的文件对象，选择面向文件的读取函数。'),
      quoted('point_key', 'points', '看右侧文件，填写保存航点数组的键，记得引号。'),
      field('start_index', '1', '第一站已经飞过，从第二个元素开始切片。'),
    ],
  },
  {
    id: 'json-message',
    title: '传一条 JSON 消息，收回升降任务',
    shortTitle: 'JSON 空中电文',
    topic: '5.3.2 · json.dumps / json.loads',
    description: '把任务字典编码成可传输的 JSON 字符串。接收端把电文恢复为字典后，按电文中的目标高度升降。',
    challenge: '在两份任务电文间切换，对照“字符串”和“恢复对象”两项，再看目标高度如何变化。',
    concept: 'JSON 字符串是 str，能打印或传给接收方。变量里保存文本时，应使用直接读取字符串的函数。',
    scenarios: [
      card('桥面高空拍摄', '桥面', 35, -17, 10),
      card('草地低空检查', '草地', 4, 17, 10),
    ],
    stages: stages('生成文字电文并前往通信点', '恢复电文并调整高度'),
    code: String.raw`import json

with open("mission-card.txt", encoding="utf-8") as f:
    area, height, x, y = f.read().split(",")
message = {"area": area, "height": int(height), "relay": [int(x), int(y)]}
payload = json.{{encode_message}}(message, ensure_ascii={{readable}})
payload_type = type(payload).__name__
commands = []
if isinstance(payload, str):
    commands.append({"action": "move", "x": message["relay"][0],
                     "y": message["relay"][1], "speed": 14})
print("电文类型：", payload_type)
print("电文内容：", payload)
# @stage
received = json.{{decode_message}}(payload)
target = received[{{target_key}}]
commands.append({"action": "altitude", "height": target, "speed": 12})
print("接收电文目标高度：", target)`,
    watch: ['message', 'payload_type', 'payload', 'received', 'target'],
    blanks: [
      field('encode_message', 'dumps', '直接返回 JSON 字符串的函数，不传文件对象。'),
      field('readable', 'False', '让中文地名在电文中直接可读，关闭 ASCII 限制。'),
      field('decode_message', 'loads', '把收到的字符串恢复为字典，填写对应函数名。'),
      quoted('target_key', 'height', '从恢复后的字典读取目标高度字段，键要带引号。'),
    ],
  },
  {
    id: 'json-radio',
    title: '识别电量与通信状态，决定是否返航',
    shortTitle: 'JSON 电量联动',
    topic: '5.3.2 · JSON 布尔值、null 与异常处理',
    description: '控制站发来无线电报文，可能电量充足、低电量、丢失电量读数或格式受损。检查条件后决定继续巡检、保持观察或返航。',
    challenge: '把返航阈值改成 25 和 45，观察同一条电量正常的报文会不会改为返航。再试丢失读数和格式受损情境。',
    concept: 'JSON 的 true、false 和 null 分别恢复成 Python 的 True、False 和 None。非法 JSON 会触发解析异常，可以为异常安排单独处理。',
    scenarios: [
      jsonFile('电量 36%，链路正常', 'radio.txt', { battery: 36, link: true, checkpoint: [21, 15] }),
      jsonFile('电量 17%，链路较弱', 'radio.txt', { battery: 17, link: false, checkpoint: [-18, 16] }),
      jsonFile('电量 48%，链路较弱', 'radio.txt', { battery: 48, link: false, checkpoint: [-18, 16] }),
      jsonFile('电量未知，链路中断', 'radio.txt', { battery: null, link: false, checkpoint: [21, 15] }),
      fixture('报文格式受损', 'radio.txt', '{"battery": 36, "link": true,, "checkpoint": [21, 15]}'),
    ],
    stages: stages('解析报文或标记损坏', '按电量与链路决定动作'),
    code: String.raw`import json

with open("radio.txt", encoding="utf-8") as f:
    text = f.read()
commands = []
try:
    signal = json.{{decode_radio}}(text)
    commands.append({"action": "altitude", "height": 23, "speed": 12})
    commands.append({"action": "move", "x": -9, "y": 12, "speed": 13})
except {{parse_error}}:
    signal = None
    commands.append({"action": "spin", "turns": 0.5,
                     "direction": "left", "speed": 150})
print("报文可解析：", signal is not None)
# @stage
limit = {{return_threshold}}
battery = signal["battery"] if signal else None
link = signal["link"] if signal else False

if battery is {{missing_battery}}:
    commands.append({"action": "return", "height": 4, "speed": 14})
elif battery < limit:
    commands.append({"action": "return", "height": 3, "speed": 14})
elif link:
    x, y = signal["checkpoint"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 14})
else:
    commands.append({"action": "orbit", "radius": 7, "laps": 0.5,
                     "direction": "right", "speed": 12})
print("电量：", battery, "链路正常：", link, "阈值：", limit)`,
    watch: ['text', 'signal', 'battery', 'link', 'limit'],
    blanks: [
      field('decode_radio', 'loads', '报文已经保存在字符串变量中，填写解析字符串的函数。'),
      field('parse_error', 'json.JSONDecodeError', '在 json 模块中查找表示 JSON 解码失败的异常类型。'),
      numeric('return_threshold', 25, 20, 50, '自定返航电量阈值，填 20 至 50 的整数。', true),
      field('missing_battery', 'None', 'JSON 中缺失的电量用 null 表示，填恢复后对应的 Python 值。'),
    ],
  },
  {
    id: 'format-compare',
    title: '同一组航点，两种恢复类型',
    shortTitle: '对照列表与元组',
    topic: '5.3.1–5.3.2 · 格式选择与恢复类型',
    description: '同一组元组航点分别用 Pickle 和 JSON 做往返转换。第一次恢复后巡航，第二次对照类型，随后把 JSON 航点明确转回元组。',
    challenge: '关注恢复类型和相等校验。观察把 JSON 数组转回元组前后，为什么相同坐标会触发不同动作。',
    concept: 'Pickle 可以直接恢复 Python 的元组。JSON 的数组恢复为列表。数值保持一致时，仍要看容器类型是否一致。',
    scenarios: [
      card('东岸回线', 16, 10, -13, 21, 0.5),
      card('西岬折线', -19, -6, 7, -22, 1),
    ],
    stages: stages('Pickle 恢复并巡航', 'JSON 恢复并比较类型', '还原元组并飞 8 字'),
    code: String.raw`import json
import pickle

with open("mission-card.txt", encoding="utf-8") as f:
    x1, y1, x2, y2, loops = map(float, f.read().split(","))
route = ((x1, y1), (x2, y2))
backup = pickle.{{backup_route}}(route)
from_pickle = pickle.loads(backup)
pickle_type = type(from_pickle).__name__
commands = [{"action": "route", "points": from_pickle, "speed": 15}]
# @stage
exported = json.dumps(route)
from_json = json.{{read_json_route}}(exported)
json_type = type(from_json).__name__
if json_type != pickle_type:
    commands.append({"action": "spin", "turns": 0.75,
                     "direction": "left", "speed": 160})
print("恢复类型：", pickle_type, json_type)
# @stage
normalized = {{sequence_type}}(tuple(point) for point in from_json)
coordinates_match = (normalized == from_pickle)
if coordinates_match:
    commands.append({"action": "figure8", "loops": loops,
                     "scale": 10, "speed": 15})
print("转换后完全相等：", coordinates_match)`,
    watch: ['from_pickle', 'pickle_type', 'from_json', 'json_type', 'normalized', 'coordinates_match'],
    blanks: [
      field('backup_route', 'dumps', '这里要把航线序列化成内存字节包，不打开文件。'),
      field('read_json_route', 'loads', '从生成的 JSON 字符串恢复数组。'),
      field('sequence_type', 'tuple', '将最外层容器也转换成元组，以匹配原来嵌套的元组。'),
    ],
  },
  {
    id: 'dispatch-capstone',
    title: '完成双格式归档，再执行巡飞返航',
    shortTitle: '双格式巡飞挑战',
    topic: '5.3 · 综合：对象、二进制文件与 JSON 文件',
    description: '先向内部的 Pickle 库封存原任务，再向合作方导出 JSON 简报。两份数据核对一致，才启动巡飞，按你设置的圈数飞完 8 字后返航。',
    challenge: '先飞半圈，再飞一圈。比较两份归档的文件预览，找出同一处中文告警及目标点都保存在哪里。',
    concept: '同样一份字典可以用两种格式保存。文件大小或文本形式可以不同，恢复后仍能用相等比较验证内容。',
    scenarios: [
      card('河口巡飞任务', '河口', -20, -11, 29, '潮位上涨'),
      card('风场巡飞任务', '风场', 22, 14, 19, '阵风提醒'),
    ],
    stages: stages('内部归档，经核对后升高', '导出对外简报，前往巡飞点', '验证双归档并执行全程'),
    code: String.raw`import json
import pickle

with open("mission-card.txt", encoding="utf-8") as f:
    area, x, y, height, alarm = f.read().split(",")
mission = {"area": area, "point": [int(x), int(y)],
           "height": int(height), "alarms": [alarm]}
with open("mission.pkl", {{cap_pickle_mode}}) as f:
    pickle.{{cap_save_pickle}}(mission, f)
with open("mission.pkl", "rb") as f:
    internal = pickle.{{cap_read_pickle}}(f)

commands = []
if internal == mission:
    commands.append({"action": "altitude", "height": internal["height"],
                     "speed": 12})
# @stage
with open("mission.json", "w", encoding="utf-8") as f:
    json.{{cap_save_json}}(internal, f, ensure_ascii={{cap_ascii}}, indent=2)
with open("mission.json", "r", encoding="utf-8") as f:
    external = json.load(f)
if external == internal:
    x, y = external["point"]
    commands.append({"action": "move", "x": x, "y": y, "speed": 15})
# @stage
coherent = (external {{cap_equal}} mission)
loops = {{cap_loops}}
if coherent:
    commands.append({"action": "figure8", "loops": loops,
                     "scale": 12, "speed": 16})
    commands.append({"action": "return", "height": 3, "speed": 15})
print("两份归档恢复结果一致：", coherent)`,
    watch: ['mission', 'internal', 'external', 'coherent', 'loops'],
    blanks: [
      quoted('cap_pickle_mode', 'wb', '创建 Pickle 二进制备份，使用带引号的写入模式。', ['"bw"', "'bw'"]),
      field('cap_save_pickle', 'dump', '把任务字典写入已经打开的二进制文件。'),
      field('cap_read_pickle', 'load', '从内部文件读取保存的字典。'),
      field('cap_save_json', 'dump', '直接把任务字典写入已经打开的 JSON 文件。'),
      field('cap_ascii', 'False', '让合作方在文件里直接阅读中文告警。'),
      field('cap_equal', '==', '比较外部恢复对象和原始任务的内容。'),
      field('cap_loops', '0.5', '半圈填 0.5，完整飞一圈填 1，预测航迹后验证。', ['1', '1.0', '.5']),
    ],
  },
];
