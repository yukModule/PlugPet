using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using Map = System.Collections.Generic.Dictionary<string,object>;

partial class Host {
    // All paths come from the local directory or the persisted config. Browser
    // requests can only refer to a catalog entry by its logical name.
    sealed class Catalog {
        static readonly StringComparer IgnoreCase=StringComparer.OrdinalIgnoreCase;
        static readonly Dictionary<string,PluginImage.Info> Cache=new Dictionary<string,PluginImage.Info>();
        readonly Dictionary<string,PluginImage.Info> info=new Dictionary<string,PluginImage.Info>(IgnoreCase);
        readonly HashSet<string> added=new HashSet<string>(IgnoreCase);
        readonly List<string> stamps=new List<string>();
        public readonly List<string> warnings=new List<string>();
        public readonly string revision;

        IEnumerable<string> Files(string folder) {
            string[] children;
            try {
                if(!Directory.Exists(folder) || (File.GetAttributes(folder)&FileAttributes.ReparsePoint)!=0)
                    return Enumerable.Empty<string>();
                children=Directory.GetFileSystemEntries(folder);
            } catch(Exception e) {
                if(!(e is IOException || e is UnauthorizedAccessException)) throw;
                warnings.Add(folder.Substring(dir.Length+1)+" 无法扫描");
                return Enumerable.Empty<string>();
            }
            var files=new List<string>();
            foreach(string path in children) {
                try {
                    var attributes=File.GetAttributes(path);
                    if((attributes&FileAttributes.ReparsePoint)!=0) continue;
                    if((attributes&FileAttributes.Directory)!=0) files.AddRange(Files(path));
                    else if(String.Equals(Path.GetExtension(path),".dll",StringComparison.OrdinalIgnoreCase)) files.Add(path);
                } catch(Exception e) {
                    if(!(e is IOException || e is UnauthorizedAccessException)) throw;
                    warnings.Add(path.Substring(dir.Length+1)+" 无法访问");
                }
            }
            return files;
        }

        public Catalog(Map cfg,string rawRevision) {
            var names=new HashSet<string>(Items(cfg,"monitors").Concat(Items(cfg,"executors")).Select(Name),IgnoreCase);
            var seen=new HashSet<string>(IgnoreCase);
            foreach(var kind in new[]{"M","R"}) {
                string group=kind=="M"?"monitors":"executors";
                var entries=Items(cfg,group).ToList();
                var paths=entries.ToLookup(m=>Path.GetFullPath(Path.Combine(dir,(string)m["dll"])),IgnoreCase);
                foreach(string path in Files(Path.Combine(dir,kind+"_patch")).OrderBy(s=>s,IgnoreCase)) {
                    string relative=path.Substring(dir.Length+1);
                    try {
                        if(path.Length>=260 || utf.GetByteCount(relative)>=260) {
                            warnings.Add(relative+" 路径过长"); continue;
                        }
                        var file=new FileInfo(path);
                        string key=relative+"|"+file.Length+"|"+file.LastWriteTimeUtc.Ticks;
                        PluginImage.Info d;
                        if(!Cache.TryGetValue(key,out d)) {
                            d=new PluginImage(path).Read(kind);
                            Cache[key]=d;
                        }
                        stamps.Add(key);
                        var configured=paths[path].FirstOrDefault();
                        if(configured!=null) {
                            info[Name(configured)]=d;
                            seen.Add(Name(configured));
                            continue;
                        }
                        if(!names.Add(d.name)) {
                            warnings.Add(relative+" 与已有插件 "+d.name+" 重名，已跳过");
                            continue;
                        }
                        var plugin=new Map{{"name",d.name},{"dll",relative},{"enabled",false},{"config",new Map()}};
                        if(kind=="M") plugin["cooldown_ms"]=10000;
                        entries.Add(plugin);
                        info[d.name]=d;
                        seen.Add(d.name);
                        added.Add(d.name);
                    } catch(Exception e) {
                        if(!(e is IOException || e is InvalidDataException || e is UnauthorizedAccessException ||
                             e is ArgumentException || e is OverflowException)) throw;
                        warnings.Add(relative+" 未读取，可能是依赖库或无效插件");
                    }
                }
                cfg[group]=entries.ToArray();
            }
            foreach(string key in Cache.Keys.Except(stamps).ToArray()) Cache.Remove(key);
            foreach(var name in names)
                if(!seen.Contains(name)) warnings.Add(name+" 未找到可读取的 DLL，保留原配置");
            revision=Revision(utf.GetBytes(rawRevision+"\n"+String.Join("\n",stamps.Concat(warnings))));
        }
        public string[] ModesFor(Map cfg) {
            return Modes(cfg).Concat(info.Values.Where(d=>d.kind=="M" && d.ports!=null)
                .SelectMany(d=>d.ports).Select(p=>p.id)).Distinct().ToArray();
        }
        public bool CanOutput(string name,string mode) {
            PluginImage.Info d;
            return !info.TryGetValue(name,out d) || d.ports==null || d.ports.Any(p=>p.id==mode);
        }
        public object Describe(Map m) {
            string id=Name(m);
            PluginImage.Info d;
            info.TryGetValue(id,out d);
            return new {name=id, enabled=m["enabled"],persist=m.ContainsKey("persist") && (bool)m["persist"],
                cooldown_ms=m.ContainsKey("cooldown_ms")?m["cooldown_ms"]:null,
                title=d==null?id:d.title,description=d==null?null:d.description,
                version=d==null?null:d.version,ports=d==null?null:d.ports,
                discovered=added.Contains(id),missing=d==null};
        }
        public void PrepareSave(Map cfg) {
            // A refresh is read-only. Do not fill Monitor's 16 slots with
            // unrelated unchecked DLLs when saving a different plugin.
            var used=new HashSet<string>((string[])((Map)cfg["bindings"])["always"]);
            foreach(var l in Items(cfg,"links")) {
                used.Add((string)l["monitor"]); used.Add((string)l["exec"]);
            }
            foreach(string group in new[]{"monitors","executors"})
                cfg[group]=Items(cfg,group).Where(m=>!added.Contains(Name(m)) ||
                    (bool)m["enabled"] || used.Contains(Name(m))).ToArray();
            Require(Items(cfg,"monitors").Length+Items(cfg,"executors").Length<=16,"Monitor 最多注册 16 个插件");
        }
    }
}
