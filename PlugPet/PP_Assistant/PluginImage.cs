using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Collections.Generic;

// Read static ABI v4 declarations from an x64 PE file. No LoadLibrary, DllMain,
// dependency resolution, or calls to code in a newly discovered DLL.
sealed class PluginImage {
    internal sealed class Port {
        public string id, label, description;
    }
    internal sealed class Info {
        public string name, title, description, kind, version;
        public Port[] ports;
    }
    struct Section {
        public int rva, start, size;
        public bool code, data;
    }
    readonly byte[] bytes;
    readonly Section[] sections;
    readonly long imageBase;
    static readonly UTF8Encoding Utf = new UTF8Encoding(false,true);
    static void Check(bool ok) {if(!ok) throw new InvalidDataException("插件描述无效");}
    int U16(int pos) {return BitConverter.ToUInt16(bytes,pos);}
    int I32(int pos) {return BitConverter.ToInt32(bytes,pos);}
    long VA(int pos) {return BitConverter.ToInt64(bytes,pos);}
    // Translate a file-backed address only within its section. Never dereference a VA.
    int Offset(long rva,int size,bool code=false) {
        foreach(var s in sections) {
            long delta=rva-s.rva;
            if((code?s.code:s.data) && delta>=0 && delta<=s.size-size)
                return s.start+(int)delta;
        }
        throw new InvalidDataException("描述地址越界");
    }
    int Pointer(int pos,int size) {return Offset(checked(VA(pos)-imageBase),size);}
    string Text(int pos,int max) {
        if(VA(pos)==0) return "";
        int start=Pointer(pos,1);
        int end=Array.IndexOf(bytes,(byte)0,start,Math.Min(max+1,bytes.Length-start));
        Check(end>=start);
        Pointer(pos,end-start+1);
        return Utf.GetString(bytes,start,end-start);
    }

    public PluginImage(string path) {
        using(var stream=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read|FileShare.Delete)) {
            Check(stream.Length>=256 && stream.Length<=64*1024*1024);
            bytes=new BinaryReader(stream).ReadBytes((int)stream.Length);
        }
        int pe=I32(60);
        Check(U16(0)==0x5a4d && pe>=64 && pe<=bytes.Length-160 && I32(pe)==0x4550 &&
              U16(pe+4)==0x8664 && (U16(pe+22)&0x2000)!=0 && U16(pe+24)==0x20b);
        imageBase=VA(pe+48);
        int count=U16(pe+6), table=pe+24+U16(pe+20);
        Check(count>0 && count<=96 && table<=bytes.Length-count*40 && imageBase>0);
        sections=new Section[count];
        for(int i=0;i<count;i++) {
            int p=table+40*i, start=I32(p+20), size=I32(p+16), flags=I32(p+36);
            Check(start>=0 && size>=0 && start<=bytes.Length-size);
            bool code=(flags&0x20000000)!=0;
            sections[i]=new Section{rva=I32(p+12),start=start,size=size,code=code,
                data=!code && (flags&0x40)!=0 && (flags&0x2000000)==0};
        }
        // Ignore unrelated runtime/support libraries even if they share a folder.
        int exports=Offset(I32(pe+136),40), names=I32(exports+24);
        Check(names>0 && names<=65536);
        int list=Offset(I32(exports+32),names*4);
        const string entry="plugin_get_api\0";
        for(int i=0;i<names;i++) {
            int pos=Offset(I32(list+4*i),1);
            if(pos<=bytes.Length-entry.Length && Encoding.ASCII.GetString(bytes,pos,entry.Length)==entry) return;
        }
        throw new InvalidDataException("未导出 plugin_get_api");
    }

    // Layout of plugin_api, plugin_manifest and plugin_port_desc in plugin_api.h
    // (Win64, ABI 4). The API, names and port arrays have static storage.
    Info ReadApi(int p,string kind) {
        Offset(checked(VA(p+32)-imageBase),1,true); // Monitor requires init
        var info=new Info {name=Text(p+8,63),version=Text(p+16,63),kind=kind};
        Check(Regex.IsMatch(info.name,@"\A[a-zA-Z0-9_-]+\z"));
        info.title=info.name;
        if(VA(p+96)==0) return info;
        int m=Pointer(p+96,56);
        info.kind=Text(m+16,1);
        Check(info.kind=="M" || info.kind=="R");
        string display=Text(m,256);
        if(display.Length>0) info.title=display;
        info.description=Text(m+8,2048);
        int ports=m+(info.kind=="M"?40:24), count=I32(ports);
        Check(count>=0 && count<=8);
        info.ports=new Port[count];
        if(count==0) return info;
        int first=Pointer(ports+8,24*count);
        var ids=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        for(int i=0;i<count;i++) {
            int at=first+i*24;
            var port=new Port{id=Text(at,31),label=Text(at+8,256),description=Text(at+16,1024)};
            Check((Regex.IsMatch(port.id,@"\A[a-zA-Z0-9_.-]+\z") ||
                   (port.id=="*" && info.kind=="R")) && port.id!="always" && ids.Add(port.id));
            info.ports[i]=port;
        }
        return info;
    }

    public Info Read(string kind) {
        // The static table is 8-byte aligned. Check callback and pointer ranges
        // before interpreting a candidate; never scan or execute instructions.
        Info found=null;
        foreach(var s in sections) {
            if(!s.data) continue;
            for(int p=s.start;p<=s.start+s.size-104;p+=8) {
                if(I32(p)!=4 || VA(p+8)<imageBase || VA(p+32)<imageBase) continue;
                Info candidate;
                try { candidate=ReadApi(p,kind); }
                catch(InvalidDataException) {continue;}
                catch(DecoderFallbackException) {continue;}
                catch(OverflowException) {continue;}
                Check(found==null);
                found=candidate;
            }
        }
        Check(found!=null && found.kind==kind);
        return found;
    }
}
